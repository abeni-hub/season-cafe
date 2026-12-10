import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import ALL_PERMISSIONS, UserRole, compute_effective_permissions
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
    piassa = Branch.objects.create(
        code="PIASSA",
        name="Piassa Café",
        branch_type=BranchType.CAFE_BRANCH,
        is_active=False,
    )
    return {"hq": hq, "bole": bole, "piassa": piassa}


@pytest.fixture
def users(branches):
    owner = User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Owner Global",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    scoped_owner = User.objects.create_user(
        email="hq-owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Co-Owner HQ",
        role=UserRole.OWNER,
        all_branches_access=False,
        branch=branches["hq"],
    )
    manager = User.objects.create_user(
        email="manager@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Manager",
        role=UserRole.MANAGER,
        branch=branches["bole"],
    )
    cashier = User.objects.create_user(
        email="cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Cashier",
        role=UserRole.CASHIER,
        branch=branches["bole"],
    )
    production = User.objects.create_user(
        email="baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Baker",
        role=UserRole.PRODUCTION_STAFF,
        branch=branches["hq"],
    )
    inventory = User.objects.create_user(
        email="store@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Storekeeper",
        role=UserRole.INVENTORY_STAFF,
        branch=branches["hq"],
    )
    return {
        "owner": owner,
        "scoped_owner": scoped_owner,
        "manager": manager,
        "cashier": cashier,
        "production": production,
        "inventory": inventory,
    }


def _auth_client(user: User) -> APIClient:
    client = APIClient()
    resp = client.post(
        "/api/v1/auth/login/",
        {"email": user.email, "password": "StrongPassword123!"},
        format="json",
    )
    assert resp.status_code == 200
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.json()['access']}")
    return client


@pytest.mark.django_db
def test_unauthenticated_access_is_blocked():
    client = APIClient()
    for path in (
        "/api/v1/auth/me/",
        "/api/v1/accounts/users/",
        "/api/v1/accounts/permissions/",
        "/api/v1/accounts/audit-logs/",
        "/api/v1/accounts/authorized-branches/",
    ):
        resp = client.get(path)
        assert resp.status_code == 401
        assert resp.json()["success"] is False


@pytest.mark.django_db
def test_role_default_permissions_and_overrides(users):
    assert set(compute_effective_permissions(users["owner"])) == set(ALL_PERMISSIONS)
    assert "employees.manage" not in compute_effective_permissions(users["manager"])
    assert "pos.use" in compute_effective_permissions(users["cashier"])
    assert "kitchen.manage" not in compute_effective_permissions(users["cashier"])
    assert "kitchen.manage" in compute_effective_permissions(users["production"])
    assert "pos.use" not in compute_effective_permissions(users["production"])
    assert "inventory.manage" in compute_effective_permissions(users["inventory"])
    assert "payments.manage" not in compute_effective_permissions(users["inventory"])

    # Revoking permission from owner removes it; granting adds it for manager
    users["owner"].revoked_permissions = ["website.manage"]
    users["owner"].save()
    assert "website.manage" not in compute_effective_permissions(users["owner"])

    users["manager"].granted_permissions = ["employees.manage"]
    users["manager"].save()
    assert "employees.manage" in compute_effective_permissions(users["manager"])


@pytest.mark.django_db
@pytest.mark.parametrize("role_key", ["manager", "cashier", "production", "inventory"])
def test_non_privileged_roles_receive_403_on_user_and_audit_endpoints(users, role_key):
    client = _auth_client(users[role_key])
    assert client.get("/api/v1/accounts/users/").status_code == 403
    assert client.post("/api/v1/accounts/users/", {}, format="json").status_code == 403
    assert client.get("/api/v1/accounts/permissions/").status_code == 403
    assert client.get("/api/v1/accounts/audit-logs/").status_code == 403


@pytest.mark.django_db
def test_owner_user_lifecycle_activation_deactivation_and_last_owner_guard(users, branches):
    owner_client = _auth_client(users["owner"])

    # Create a new inventory staff member
    create_resp = owner_client.post(
        "/api/v1/accounts/users/",
        {
            "email": "new.stock@seasoncake.example",
            "full_name": "New Storekeeper",
            "password": "StrongPassword123!",
            "role": UserRole.INVENTORY_STAFF,
            "branch_id": str(branches["hq"].id),
            "preferred_language": "am",
        },
        format="json",
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["role"] == UserRole.INVENTORY_STAFF
    assert created["branch_id"] == str(branches["hq"].id)
    assert AuditLog.objects.filter(action="user.created", target_id=created["id"]).exists()

    # Log in as the created user, then deactivate via owner -> active token immediately blocked
    created_user = User.objects.get(pk=created["id"])
    staff_client = _auth_client(created_user)
    assert staff_client.get("/api/v1/auth/me/").status_code == 200

    deact_resp = owner_client.post(f"/api/v1/accounts/users/{created['id']}/deactivate/")
    assert deact_resp.status_code == 200
    assert deact_resp.json()["is_active"] is False
    assert AuditLog.objects.filter(action="user.deactivated", target_id=created["id"]).exists()
    assert staff_client.get("/api/v1/auth/me/").status_code == 401

    # Reactivate user
    act_resp = owner_client.post(f"/api/v1/accounts/users/{created['id']}/activate/")
    assert act_resp.status_code == 200
    assert act_resp.json()["is_active"] is True
    assert AuditLog.objects.filter(action="user.activated", target_id=created["id"]).exists()

    # Self-deactivation and self-deletion are rejected
    assert owner_client.post(f"/api/v1/accounts/users/{users['owner'].id}/deactivate/").status_code == 400
    assert owner_client.delete(f"/api/v1/accounts/users/{users['owner'].id}/").status_code == 400

    # Deactivate scoped_owner first, then verify last active owner cannot be deactivated or demoted
    assert owner_client.post(f"/api/v1/accounts/users/{users['scoped_owner'].id}/deactivate/").status_code == 200
    demote_resp = owner_client.patch(
        f"/api/v1/accounts/users/{users['owner'].id}/",
        {"role": UserRole.MANAGER},
        format="json",
    )
    assert demote_resp.status_code == 400
    assert demote_resp.json()["error"]["code"] == "last_active_owner"

    # Delete created staff member
    del_resp = owner_client.delete(f"/api/v1/accounts/users/{created['id']}/")
    assert del_resp.status_code == 204
    assert AuditLog.objects.filter(action="user.deleted", target_id=created["id"]).exists()


@pytest.mark.django_db
def test_branch_access_scoping_for_owner_and_branch_staff(users, branches):
    # Global owner accesses all active branches (excludes inactive PIASSA)
    global_owner_client = _auth_client(users["owner"])
    global_branches = global_owner_client.get("/api/v1/accounts/authorized-branches/").json()
    assert global_branches["all_branches_access"] is True
    assert {b["code"] for b in global_branches["branches"]} == {"HQ", "BOLE"}

    # Scoped owner can access HQ, cannot access BOLE or ?branch_id=all
    scoped_client = _auth_client(users["scoped_owner"])
    scoped_branches = scoped_client.get("/api/v1/accounts/authorized-branches/").json()
    assert scoped_branches["all_branches_access"] is False
    assert [b["code"] for b in scoped_branches["branches"]] == ["HQ"]
    assert scoped_client.get(f"/api/v1/accounts/users/?branch_id={branches['hq'].id}").status_code == 200
    assert scoped_client.get(f"/api/v1/accounts/users/?branch_id={branches['bole'].id}").status_code == 403
    assert scoped_client.get("/api/v1/accounts/users/?branch_id=all").status_code == 403

    # Grant employees.manage to Bole Manager -> only sees Bole users and cannot manage HQ or create Owners
    users["manager"].granted_permissions = ["employees.manage"]
    users["manager"].save()
    mgr_client = _auth_client(users["manager"])

    list_resp = mgr_client.get("/api/v1/accounts/users/")
    assert list_resp.status_code == 200
    listed_emails = {item["email"] for item in list_resp.json()["results"]}
    assert users["cashier"].email in listed_emails
    assert users["production"].email not in listed_emails

    # Cross-branch query or user creation outside manager's branch is rejected with 403
    assert mgr_client.get(f"/api/v1/accounts/users/?branch_id={branches['hq'].id}").status_code == 403
    cross_create = mgr_client.post(
        "/api/v1/accounts/users/",
        {
            "email": "hq.new@seasoncake.example",
            "full_name": "Unauthorized HQ Staff",
            "password": "StrongPassword123!",
            "role": UserRole.PRODUCTION_STAFF,
            "branch_id": str(branches["hq"].id),
        },
        format="json",
    )
    assert cross_create.status_code == 403

    # Privilege escalation attempt (creating Owner or modifying permissions without permissions.manage) is blocked
    owner_create = mgr_client.post(
        "/api/v1/accounts/users/",
        {
            "email": "rogue.owner@seasoncake.example",
            "full_name": "Rogue Owner",
            "password": "StrongPassword123!",
            "role": UserRole.OWNER,
        },
        format="json",
    )
    assert owner_create.status_code == 403

    perm_escalation = mgr_client.patch(
        f"/api/v1/accounts/users/{users['cashier'].id}/",
        {"granted_permissions": ["employees.manage"]},
        format="json",
    )
    assert perm_escalation.status_code == 403
