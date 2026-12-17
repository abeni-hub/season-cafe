import importlib
import sys
from decimal import Decimal
from typing import ClassVar

import pytest
from django.conf import settings
from django.core.cache import caches
from django.test import override_settings
from django.urls import clear_url_caches, get_resolver
from rest_framework import viewsets
from rest_framework.test import APIClient, APIRequestFactory

from apps.accounts.models import User
from apps.accounts.permissions import HasActionPermissions
from apps.accounts.rbac import UserRole
from apps.accounts.throttling import LoginRateThrottle, PasswordResetRateThrottle
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.reporting.exporters import build_csv_export


def test_every_action_permissions_viewset_maps_all_routes():
    """Verify every DRF ViewSet using HasActionPermissions maps all routes and defaults fail-closed."""
    resolver = get_resolver()
    checked = 0

    def walk(patterns):
        nonlocal checked
        for pattern in patterns:
            if hasattr(pattern, "url_patterns"):
                walk(pattern.url_patterns)
                continue
            callback = getattr(pattern, "callback", None)
            cls = getattr(callback, "cls", None)
            if not cls or not issubclass(cls, viewsets.GenericViewSet):
                continue
            action_perms = getattr(cls, "action_permissions", None)
            if action_perms is None:
                continue
            checked += 1
            actions = getattr(callback, "actions", {}) or {}
            allowed_methods = set(getattr(cls, "http_method_names", ()))
            overrides_get_permissions = "get_permissions" in cls.__dict__
            if not overrides_get_permissions:
                unmapped = [
                    act
                    for http_method, act in actions.items()
                    if http_method in allowed_methods
                    and act not in action_perms
                    and act not in {"metadata", "options", "head"}
                ]
                assert not unmapped, f"{cls.__name__} missing action_permissions for {unmapped}"

    walk(resolver.url_patterns)
    assert checked >= 20


def test_has_action_permissions_fails_closed_for_unmapped_action(db):
    user = User.objects.create_user(
        email="failclosed@seasoncake.example",
        password="StrongPassword123!",
        full_name="Tester",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    req = APIRequestFactory().get("/dummy/")
    req.user = user

    class DummyView:
        http_method_names = ("get",)
        action = "unmapped_custom_action"
        action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {"list": ("orders.view",)}

    perm = HasActionPermissions()
    assert perm.has_permission(req, DummyView()) is False


def test_csv_export_neutralizes_formula_injection_but_keeps_numeric_negatives():
    csv_bytes = build_csv_export(
        [
            ["Name", "Amount", "Note"],
            ["=CMD('calc')", Decimal("-125.50"), "+2+2"],
            ["@SUM(A1:A2)", "-99.00", "-cmd|'/C calc'!A0"],
            ["\t=1+1", "150.00", "Safe Cake"],
        ]
    )
    decoded = csv_bytes.decode("utf-8-sig")
    assert "'=CMD('calc')" in decoded
    assert "'+2+2" in decoded
    assert "'@SUM(A1:A2)" in decoded
    assert "'-cmd|'/C calc'!A0" in decoded
    assert "'\t=1+1" in decoded
    # Genuine negative numbers remain numeric rather than quoted
    assert ",-125.50," in decoded
    assert ",-99.00," in decoded


@pytest.mark.django_db
def test_login_and_password_reset_throttles_resist_xff_header_spoofing(monkeypatch):
    caches["default"].clear()
    monkeypatch.setattr(LoginRateThrottle, "THROTTLE_RATES", {"login": "3/min"})
    monkeypatch.setattr(PasswordResetRateThrottle, "THROTTLE_RATES", {"password_reset": "2/min"})

    assert settings.REST_FRAMEWORK.get("NUM_PROXIES", 0) >= 1

    client = APIClient()
    # Attacker tries spoofing leftmost X-Forwarded-For IP while real rightmost proxy client stays 198.51.100.7
    for idx in range(3):
        resp = client.post(
            "/api/v1/auth/login/",
            {"email": "nonexistent@seasoncake.example", "password": "wrong"},
            format="json",
            HTTP_X_FORWARDED_FOR=f"10.0.0.{idx + 1}, 198.51.100.7",
        )
        assert resp.status_code == 401

    throttled_login = client.post(
        "/api/v1/auth/login/",
        {"email": "nonexistent@seasoncake.example", "password": "wrong"},
        format="json",
        HTTP_X_FORWARDED_FOR="10.0.0.99, 198.51.100.7",
    )
    assert throttled_login.status_code == 429

    for idx in range(2):
        reset_resp = client.post(
            "/api/v1/auth/password/reset/",
            {"email": "nonexistent@seasoncake.example"},
            format="json",
            HTTP_X_FORWARDED_FOR=f"172.16.0.{idx + 1}, 198.51.100.8",
        )
        assert reset_resp.status_code == 200

    throttled_reset = client.post(
        "/api/v1/auth/password/reset/",
        {"email": "nonexistent@seasoncake.example"},
        format="json",
        HTTP_X_FORWARDED_FOR="172.16.0.99, 198.51.100.8",
    )
    assert throttled_reset.status_code == 429
    caches["default"].clear()


@pytest.mark.django_db
def test_non_owner_settings_write_and_cross_actor_activity_log_blocked():
    bole = Branch.objects.create(code="BOLE", name="Bole", branch_type=BranchType.CAFE_BRANCH)
    BranchOperationalSettings.objects.create(branch=bole)
    cashier = User.objects.create_user(
        email="sec.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Sec Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )
    other = User.objects.create_user(
        email="sec.other@seasoncake.example",
        password="StrongPassword123!",
        full_name="Sec Other",
        role=UserRole.MANAGER,
        branch=bole,
    )

    client = APIClient()
    client.force_authenticate(user=cashier)
    assert client.patch("/api/v1/core/business-settings/", {"business_name": "Hacked"}, format="json").status_code == 403
    assert client.get(f"/api/v1/core/activity-logs/?actor={other.id}").status_code == 403


def test_api_docs_disabled_when_enable_api_docs_false():
    with override_settings(DEBUG=False, ENABLE_API_DOCS=False):
        import config.api_v1_urls as api_urls
        import config.urls as root_urls

        try:
            importlib.reload(api_urls)
            importlib.reload(root_urls)
            clear_url_caches()
            client = APIClient()
            assert client.get("/api/v1/schema/").status_code == 404
            assert client.get("/api/v1/docs/").status_code == 404
        finally:
            # Restore original test URL routing for subsequent tests
            with override_settings(DEBUG=False, ENABLE_API_DOCS=True):
                importlib.reload(api_urls)
                importlib.reload(root_urls)
                clear_url_caches()
            sys.modules["config.api_v1_urls"] = api_urls
            sys.modules["config.urls"] = root_urls
