import re
from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import PasswordResetToken, User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchType
from apps.core.models import AuditLog


@pytest.fixture
def branches(db):
    hq = Branch.objects.create(
        code="HQ",
        name="Home Bakery & Central Kitchen",
        branch_type=BranchType.KITCHEN_HUB,
        is_active=True,
    )
    bole = Branch.objects.create(
        code="BOLE",
        name="Bole Flagship Café",
        branch_type=BranchType.CAFE_BRANCH,
        is_active=True,
    )
    return {"hq": hq, "bole": bole}


@pytest.fixture
def owner_user(db):
    return User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Mrs. Ejiro Season",
        role=UserRole.OWNER,
        all_branches_access=True,
    )


@pytest.fixture
def cashier_user(branches):
    return User.objects.create_user(
        email="cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Ngozi Café",
        role=UserRole.CASHIER,
        branch=branches["bole"],
    )


def _login(client: APIClient, email: str, password: str):
    return client.post(
        "/api/v1/auth/login/",
        {"email": email, "password": password},
        format="json",
    )


@pytest.mark.django_db
def test_login_success_case_insensitive_and_records_audit(owner_user):
    client = APIClient()
    response = _login(client, "  OWNER@seasoncake.example ", "StrongPassword123!")

    assert response.status_code == 200
    data = response.json()
    assert "access" in data
    assert "refresh" in data
    assert data["user"]["email"] == "owner@seasoncake.example"
    assert data["user"]["role"] == UserRole.OWNER
    assert data["user"]["has_global_branch_access"] is True
    assert "employees.manage" in data["user"]["effective_permissions"]
    assert AuditLog.objects.filter(action="auth.login", actor=owner_user).exists()


@pytest.mark.django_db
def test_login_invalid_credentials_and_inactive_user(cashier_user):
    client = APIClient()

    bad_resp = _login(client, "cashier@seasoncake.example", "WrongPass999!")
    assert bad_resp.status_code == 401
    assert bad_resp.json()["success"] is False
    assert bad_resp.json()["error"]["code"] == "authentication_failed"
    assert AuditLog.objects.filter(
        action="auth.login_failed",
        actor_email="cashier@seasoncake.example",
    ).exists()

    cashier_user.is_active = False
    cashier_user.save(update_fields=["is_active"])
    inactive_resp = _login(client, "cashier@seasoncake.example", "StrongPassword123!")
    assert inactive_resp.status_code == 403
    assert inactive_resp.json()["error"]["code"] == "account_inactive"


@pytest.mark.django_db
def test_jwt_refresh_rotation_and_logout_blacklists_token(cashier_user, owner_user):
    client = APIClient()
    login_data = _login(client, cashier_user.email, "StrongPassword123!").json()
    refresh = login_data["refresh"]

    refresh_resp = client.post("/api/v1/auth/refresh/", {"refresh": refresh}, format="json")
    assert refresh_resp.status_code == 200
    new_refresh = refresh_resp.json()["refresh"]
    new_access = refresh_resp.json()["access"]
    assert new_refresh != refresh

    # Reusing rotated refresh token must fail
    reuse_resp = client.post("/api/v1/auth/refresh/", {"refresh": refresh}, format="json")
    assert reuse_resp.status_code == 401

    # Submitting another user's token on logout must fail
    owner_login = _login(client, owner_user.email, "StrongPassword123!").json()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {new_access}")
    mismatch_resp = client.post(
        "/api/v1/auth/logout/",
        {"refresh": owner_login["refresh"]},
        format="json",
    )
    assert mismatch_resp.status_code == 403

    # Logging out blacklists current refresh token and revokes sessions when all_sessions=True
    logout_resp = client.post(
        "/api/v1/auth/logout/",
        {"refresh": new_refresh, "all_sessions": True},
        format="json",
    )
    assert logout_resp.status_code == 200
    assert AuditLog.objects.filter(action="auth.logout", actor=cashier_user).exists()

    # Old refresh and old access token are now invalid
    assert client.post("/api/v1/auth/refresh/", {"refresh": new_refresh}, format="json").status_code == 401
    assert client.get("/api/v1/auth/me/").status_code == 401


@pytest.mark.django_db
def test_me_endpoint_allows_safe_profile_updates_and_ignores_privilege_fields(cashier_user):
    client = APIClient()
    access = _login(client, cashier_user.email, "StrongPassword123!").json()["access"]
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    patch_resp = client.patch(
        "/api/v1/auth/me/",
        {
            "full_name": "Ngozi Updated",
            "preferred_language": "am",
            "role": "owner",
            "all_branches_access": True,
            "granted_permissions": ["employees.manage"],
        },
        format="json",
    )
    assert patch_resp.status_code == 200
    body = patch_resp.json()
    assert body["full_name"] == "Ngozi Updated"
    assert body["preferred_language"] == "am"
    assert body["role"] == UserRole.CASHIER
    assert body["all_branches_access"] is False
    assert "employees.manage" not in body["effective_permissions"]
    assert AuditLog.objects.filter(action="user.profile_updated", actor=cashier_user).exists()


@pytest.mark.django_db
def test_password_change_revokes_existing_tokens_and_updates_password(cashier_user):
    client = APIClient()
    tokens = _login(client, cashier_user.email, "StrongPassword123!").json()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")

    wrong_resp = client.post(
        "/api/v1/auth/password/change/",
        {
            "current_password": "WrongPassword!",
            "new_password": "NewStrongPassword456!",
            "confirm_password": "NewStrongPassword456!",
        },
        format="json",
    )
    assert wrong_resp.status_code == 400
    assert wrong_resp.json()["error"]["code"] == "invalid_current_password"

    ok_resp = client.post(
        "/api/v1/auth/password/change/",
        {
            "current_password": "StrongPassword123!",
            "new_password": "NewStrongPassword456!",
            "confirm_password": "NewStrongPassword456!",
        },
        format="json",
    )
    assert ok_resp.status_code == 200
    assert AuditLog.objects.filter(action="auth.password_changed", actor=cashier_user).exists()

    # Old access and refresh tokens are immediately invalidated
    assert client.get("/api/v1/auth/me/").status_code == 401
    assert client.post("/api/v1/auth/refresh/", {"refresh": tokens["refresh"]}, format="json").status_code == 401

    # Old password fails, new password works
    client.credentials()
    assert _login(client, cashier_user.email, "StrongPassword123!").status_code == 401
    assert _login(client, cashier_user.email, "NewStrongPassword456!").status_code == 200


@pytest.mark.django_db
def test_password_reset_workflow_single_use_and_expiry(cashier_user):
    client = APIClient()
    old_tokens = _login(client, cashier_user.email, "StrongPassword123!").json()

    # Unknown email returns generic 200 without sending email
    unknown_resp = client.post(
        "/api/v1/auth/password/reset/",
        {"email": "nonexistent@seasoncake.example"},
        format="json",
    )
    assert unknown_resp.status_code == 200
    assert len(mail.outbox) == 0

    # Active user triggers email with token
    req_resp = client.post(
        "/api/v1/auth/password/reset/",
        {"email": cashier_user.email},
        format="json",
    )
    assert req_resp.status_code == 200
    assert "token" not in req_resp.json()
    assert len(mail.outbox) == 1
    match = re.search(r"minutes:\n(\S+)", mail.outbox[0].body)
    assert match is not None
    raw_token = match.group(1)

    # Expired token fails
    token_obj = PasswordResetToken.objects.get(user=cashier_user, used_at__isnull=True)
    token_obj.expires_at = timezone.now() - timedelta(minutes=1)
    token_obj.save(update_fields=["expires_at"])
    expired_resp = client.post(
        "/api/v1/auth/password/reset/confirm/",
        {
            "token": raw_token,
            "new_password": "ResetPassword789!",
            "confirm_password": "ResetPassword789!",
        },
        format="json",
    )
    assert expired_resp.status_code == 400
    assert expired_resp.json()["error"]["code"] == "invalid_reset_token"

    # Re-request creates fresh token and invalidates prior one
    client.post("/api/v1/auth/password/reset/", {"email": cashier_user.email}, format="json")
    assert len(mail.outbox) == 2
    fresh_token = re.search(r"minutes:\n(\S+)", mail.outbox[1].body).group(1)

    confirm_resp = client.post(
        "/api/v1/auth/password/reset/confirm/",
        {
            "token": fresh_token,
            "new_password": "ResetPassword789!",
            "confirm_password": "ResetPassword789!",
        },
        format="json",
    )
    assert confirm_resp.status_code == 200
    assert AuditLog.objects.filter(action="auth.password_reset_confirmed", actor=cashier_user).exists()

    # Token is single-use
    reuse_resp = client.post(
        "/api/v1/auth/password/reset/confirm/",
        {
            "token": fresh_token,
            "new_password": "AnotherPassword000!",
            "confirm_password": "AnotherPassword000!",
        },
        format="json",
    )
    assert reuse_resp.status_code == 400

    # Prior tokens revoked and new password succeeds
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {old_tokens['access']}")
    assert client.get("/api/v1/auth/me/").status_code == 401
    client.credentials()
    assert _login(client, cashier_user.email, "ResetPassword789!").status_code == 200
