import pytest
from rest_framework.test import APIClient

from apps.accounts.models import StaffProfile, User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.core.models import AuditLog


@pytest.fixture
def branch_setup(db):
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
    owner = User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Mrs. Ejiro Season",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    scoped_owner = User.objects.create_user(
        email="hq.owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Co-Owner",
        role=UserRole.OWNER,
        all_branches_access=False,
        branch=hq,
    )
    bole_manager = User.objects.create_user(
        email="bole.mgr@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Manager",
        role=UserRole.MANAGER,
        branch=bole,
        granted_permissions=["employees.manage"],
    )
    bole_cashier = User.objects.create_user(
        email="bole.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )
    hq_baker = User.objects.create_user(
        email="hq.baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Baker",
        role=UserRole.PRODUCTION_STAFF,
        branch=hq,
    )
    return {
        "hq": hq,
        "bole": bole,
        "owner": owner,
        "scoped_owner": scoped_owner,
        "bole_manager": bole_manager,
        "bole_cashier": bole_cashier,
        "hq_baker": hq_baker,
    }


def _client_for(user: User) -> APIClient:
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
def test_branch_creation_settings_and_isolation(branch_setup):
    owner_client = _client_for(branch_setup["owner"])
    scoped_client = _client_for(branch_setup["scoped_owner"])
    cashier_client = _client_for(branch_setup["bole_cashier"])

    # Global owner creates a new branch -> operational settings created automatically
    create_resp = owner_client.post(
        "/api/v1/branches/",
        {
            "code": "cmc",
            "name": "CMC Café",
            "branch_type": BranchType.CAFE_BRANCH,
            "address": "CMC Michael, Addis Ababa",
            "operational_settings": {
                "daily_target_etb": "45000.00",
                "minimum_deposit_percent": "40.00",
            },
        },
        format="json",
    )
    assert create_resp.status_code == 201
    cmc = create_resp.json()
    assert cmc["code"] == "CMC"
    assert cmc["operational_settings"]["daily_target_etb"] == "45000.00"
    assert cmc["operational_settings"]["allow_negative_stock"] is False
    assert AuditLog.objects.filter(action="branch.created", target_id=cmc["id"]).exists()

    # Non-global owners and staff cannot create branches
    assert scoped_client.post("/api/v1/branches/", {"code": "X", "name": "X"}, format="json").status_code == 403
    assert cashier_client.post("/api/v1/branches/", {"code": "X", "name": "X"}, format="json").status_code == 403

    branch_update = owner_client.patch(
        f"/api/v1/branches/{branch_setup['bole'].id}/",
        {"name": "Bole Flagship Updated", "phone": "+251912345678"},
        format="json",
    )
    assert branch_update.status_code == 200
    assert branch_update.json()["name"] == "Bole Flagship Updated"
    assert Branch.objects.get(pk=branch_setup["bole"].id).phone == "+251912345678"
    assert AuditLog.objects.filter(action="branch.updated", target_id=str(branch_setup["bole"].id)).exists()
    assert (
        cashier_client.patch(
            f"/api/v1/branches/{branch_setup['bole'].id}/",
            {"name": "Unauthorized Edit"},
            format="json",
        ).status_code
        == 403
    )

    # Branch isolation on list and detail
    cashier_branches = cashier_client.get("/api/v1/branches/").json()["results"]
    assert [b["code"] for b in cashier_branches] == ["BOLE"]
    assert cashier_client.get(f"/api/v1/branches/{branch_setup['hq'].id}/").status_code == 403
    assert cashier_client.get(f"/api/v1/branches/{branch_setup['hq'].id}/settings/").status_code == 403

    # Cashier can read own branch settings, cannot update them
    own_settings = cashier_client.get(f"/api/v1/branches/{branch_setup['bole'].id}/settings/")
    assert own_settings.status_code == 200
    assert (
        cashier_client.patch(
            f"/api/v1/branches/{branch_setup['bole'].id}/settings/",
            {"allow_negative_stock": True},
            format="json",
        ).status_code
        == 403
    )

    # Owner updates operational settings
    patch_settings = owner_client.patch(
        f"/api/v1/branches/{branch_setup['bole'].id}/settings/",
        {"daily_target_etb": "75000.55", "minimum_deposit_percent": "60.00"},
        format="json",
    )
    assert patch_settings.status_code == 200
    assert patch_settings.json()["daily_target_etb"] == "75000.55"
    assert BranchOperationalSettings.objects.get(branch=branch_setup["bole"]).minimum_deposit_percent == 60
    assert AuditLog.objects.filter(action="branch.settings_updated", branch=branch_setup["bole"]).exists()


@pytest.mark.django_db
def test_staff_profile_branch_isolation_and_user_branch_assignment(branch_setup):
    owner_client = _client_for(branch_setup["owner"])
    mgr_client = _client_for(branch_setup["bole_manager"])
    hq = branch_setup["hq"]
    bole = branch_setup["bole"]

    # Owner creates an HQ staff profile
    hq_profile_resp = owner_client.post(
        "/api/v1/accounts/staff-profiles/",
        {
            "user_id": str(branch_setup["hq_baker"].id),
            "branch_id": str(hq.id),
            "full_name": "Sadiq Ahmed",
            "role": UserRole.PRODUCTION_STAFF,
            "role_title": "Head Baker",
            "rest_day": "mon",
        },
        format="json",
    )
    assert hq_profile_resp.status_code == 201
    hq_profile_id = hq_profile_resp.json()["id"]

    # Bole Manager creates a Bole staff profile
    bole_profile_resp = mgr_client.post(
        "/api/v1/accounts/staff-profiles/",
        {
            "branch_id": str(bole.id),
            "full_name": "Tigist Alemu",
            "role": UserRole.CASHIER,
            "role_title": "Counter & Packing",
            "rest_day": "sun",
        },
        format="json",
    )
    assert bole_profile_resp.status_code == 201
    bole_profile_id = bole_profile_resp.json()["id"]

    # Bole Manager sees ONLY Bole profiles and gets 403 on HQ profile or creating in HQ
    mgr_list = mgr_client.get("/api/v1/accounts/staff-profiles/").json()["results"]
    assert [p["full_name"] for p in mgr_list] == ["Tigist Alemu"]
    assert mgr_client.get(f"/api/v1/accounts/staff-profiles/{hq_profile_id}/").status_code == 403
    assert (
        mgr_client.post(
            "/api/v1/accounts/staff-profiles/",
            {
                "branch_id": str(hq.id),
                "full_name": "Cross Branch",
                "role": UserRole.CASHIER,
                "role_title": "Cashier",
            },
            format="json",
        ).status_code
        == 403
    )

    # Attendance update inside own branch works and records audit
    att_resp = mgr_client.post(
        f"/api/v1/accounts/staff-profiles/{bole_profile_id}/attendance/",
        {"today_status": "rest_day", "rest_day": "fri"},
        format="json",
    )
    assert att_resp.status_code == 200
    assert att_resp.json()["today_status"] == "rest_day"
    assert att_resp.json()["rest_day"] == "fri"
    assert StaffProfile.objects.get(pk=bole_profile_id).rest_day == "fri"

    # Mismatched linked user branch is rejected
    mismatch_resp = owner_client.post(
        "/api/v1/accounts/staff-profiles/",
        {
            "user_id": str(branch_setup["bole_cashier"].id),
            "branch_id": str(hq.id),
            "full_name": "Mismatch",
            "role": UserRole.CASHIER,
            "role_title": "Cashier",
        },
        format="json",
    )
    assert mismatch_resp.status_code == 400
    assert mismatch_resp.json()["error"]["code"] == "user_branch_mismatch"

    # Branch-scoped Manager can deactivate and then reactivate a user in their own branch
    cashier_id = str(branch_setup["bole_cashier"].id)
    assert mgr_client.post(f"/api/v1/accounts/users/{cashier_id}/deactivate/").status_code == 200
    assert mgr_client.post(f"/api/v1/accounts/users/{cashier_id}/activate/").status_code == 200

    # Owner assigns branch and role explicitly
    assign_resp = owner_client.post(
        f"/api/v1/accounts/users/{cashier_id}/assign-branch/",
        {
            "branch_id": str(hq.id),
            "authorized_branch_ids": [str(bole.id)],
            "role": UserRole.INVENTORY_STAFF,
        },
        format="json",
    )
    assert assign_resp.status_code == 200
    assigned = assign_resp.json()
    assert assigned["branch_id"] == str(hq.id)
    assert assigned["role"] == UserRole.INVENTORY_STAFF
    assert {b["code"] for b in assigned["authorized_branches"]} == {"BOLE"}
    assert AuditLog.objects.filter(action="user.branch_assigned", target_id=cashier_id).exists()


@pytest.mark.django_db
def test_staff_profile_work_hours_and_break_validation(branch_setup):
    owner_client = _client_for(branch_setup["owner"])
    bole = branch_setup["bole"]

    # Create staff with explicit shift and break window
    resp = owner_client.post(
        "/api/v1/accounts/staff-profiles/",
        {
            "branch_id": str(bole.id),
            "full_name": "Meron Tadesse",
            "role": UserRole.PRODUCTION_STAFF,
            "role_title": "Pastry Chef",
            "rest_day": "wed",
            "work_start_time": "06:30",
            "work_end_time": "14:30",
            "break_start_time": "10:30",
            "break_end_time": "11:15",
        },
        format="json",
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["work_start_time"] == "06:30"
    assert data["work_end_time"] == "14:30"
    assert data["break_start_time"] == "10:30"
    assert data["break_end_time"] == "11:15"

    # Invalid break outside working hours rejected
    bad_resp = owner_client.post(
        "/api/v1/accounts/staff-profiles/",
        {
            "branch_id": str(bole.id),
            "full_name": "Invalid Break",
            "role": UserRole.CASHIER,
            "role_title": "Cashier",
            "rest_day": "sun",
            "work_start_time": "08:00",
            "work_end_time": "16:00",
            "break_start_time": "15:30",
            "break_end_time": "16:30",
        },
        format="json",
    )
    assert bad_resp.status_code == 400
