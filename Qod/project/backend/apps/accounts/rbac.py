from django.core.exceptions import ValidationError
from django.db import models


class UserRole(models.TextChoices):
    OWNER = "owner", "Owner"
    MANAGER = "manager", "Café Staff (Manager)"
    CASHIER = "cashier", "Café Staff"
    PRODUCTION_STAFF = "production_staff", "Kitchen Staff"
    INVENTORY_STAFF = "inventory_staff", "Kitchen Staff (Inventory)"


ALL_PERMISSIONS: tuple[str, ...] = (
    "dashboard.view",
    "finance.view",
    "pos.use",
    "orders.view",
    "orders.create",
    "orders.manage",
    "orders.receive_dispatch",
    "orders.deliver",
    "handover.confirm",
    "kitchen.view",
    "kitchen.manage",
    "production.view",
    "production.manage",
    "inventory.view",
    "inventory.manage",
    "batches.view",
    "batches.create",
    "material_requests.view",
    "material_requests.create",
    "material_requests.issue",
    "recipes.manage",
    "transfers.manage",
    "products.view",
    "catalogue.manage",
    "customers.manage",
    "payments.view",
    "payments.manage",
    "reports.view",
    "expenses.manage",
    "employees.manage",
    "permissions.manage",
    "website.manage",
    "notifications.view",
)

ALL_PERMISSIONS_SET: frozenset[str] = frozenset(ALL_PERMISSIONS)

ROLE_DEFAULT_PERMISSIONS: dict[str, tuple[str, ...]] = {
    UserRole.OWNER: ALL_PERMISSIONS,
    UserRole.MANAGER: (
        "dashboard.view",
        "pos.use",
        "orders.view",
        "orders.create",
        "orders.manage",
        "orders.receive_dispatch",
        "orders.deliver",
        "handover.confirm",
        "kitchen.view",
        "kitchen.manage",
        "production.view",
        "production.manage",
        "inventory.view",
        "inventory.manage",
        "batches.view",
        "batches.create",
        "material_requests.view",
        "material_requests.create",
        "material_requests.issue",
        "recipes.manage",
        "transfers.manage",
        "products.view",
        "catalogue.manage",
        "customers.manage",
        "payments.view",
        "payments.manage",
        "reports.view",
        "notifications.view",
    ),
    UserRole.CASHIER: (
        "dashboard.view",
        "pos.use",
        "orders.view",
        "orders.create",
        "orders.receive_dispatch",
        "orders.deliver",
        "handover.confirm",
        "inventory.view",
        "payments.view",
        "payments.manage",
        "products.view",
        "notifications.view",
    ),
    UserRole.PRODUCTION_STAFF: (
        "dashboard.view",
        "orders.view",
        "kitchen.view",
        "kitchen.manage",
        "production.view",
        "production.manage",
        "inventory.view",
        "batches.view",
        "batches.create",
        "material_requests.view",
        "material_requests.create",
        "recipes.manage",
        "products.view",
        "notifications.view",
    ),
    UserRole.INVENTORY_STAFF: (
        "dashboard.view",
        "inventory.view",
        "inventory.manage",
        "batches.view",
        "material_requests.view",
        "material_requests.issue",
        "transfers.manage",
        "products.view",
        "notifications.view",
    ),
}


def validate_permission_list(permissions: object, *, field_name: str = "permissions") -> list[str]:
    """Ensure a permission override field contains only known unique permission strings."""
    if not isinstance(permissions, list):
        raise ValidationError({field_name: "Must be a list of permission codes."})
    cleaned: list[str] = []
    unknown: list[str] = []
    for item in permissions:
        if not isinstance(item, str):
            raise ValidationError({field_name: "Each permission must be a string."})
        code = item.strip()
        if code not in ALL_PERMISSIONS_SET:
            unknown.append(code)
        elif code not in cleaned:
            cleaned.append(code)
    if unknown:
        raise ValidationError(
            {field_name: f"Unknown permission code(s): {', '.join(unknown)}"}
        )
    return cleaned


def compute_effective_permissions(user: object) -> list[str]:
    """Compute sorted effective permissions for a user account."""
    if not getattr(user, "is_active", False):
        return []

    revoked = set(getattr(user, "revoked_permissions", []) or [])
    if getattr(user, "is_superuser", False) or getattr(user, "role", None) == UserRole.OWNER:
        effective = ALL_PERMISSIONS_SET - revoked
    else:
        defaults = set(ROLE_DEFAULT_PERMISSIONS.get(getattr(user, "role", ""), ()))
        granted = set(getattr(user, "granted_permissions", []) or [])
        effective = (defaults | granted) - revoked

    return [perm for perm in ALL_PERMISSIONS if perm in effective]


def user_has_permission(user: object, permission: str) -> bool:
    """Return True if an authenticated active user holds the given permission."""
    if not user or not getattr(user, "is_authenticated", False) or not getattr(user, "is_active", False):
        return False
    return permission in compute_effective_permissions(user)


def user_has_any_permission(user: object, permissions: tuple[str, ...] | list[str]) -> bool:
    """Return True if an authenticated active user holds at least one listed permission."""
    if not permissions:
        return True
    effective = set(compute_effective_permissions(user))
    if not effective:
        return False
    return any(perm in effective for perm in permissions)
