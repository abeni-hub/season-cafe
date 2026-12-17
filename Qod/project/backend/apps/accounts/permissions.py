from typing import Any
from uuid import UUID

from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.views import APIView

from apps.accounts.rbac import UserRole, user_has_any_permission, user_has_permission


def require_permissions(*permissions: str, require_all: bool = False) -> type[BasePermission]:
    """Create a DRF permission class enforcing one or more ERP permission codes."""

    class _ErpPermission(BasePermission):
        def has_permission(self, request: Request, view: APIView) -> bool:
            user = request.user
            if not user or not user.is_authenticated or not user.is_active:
                return False
            if require_all:
                return all(user_has_permission(user, perm) for perm in permissions)
            return user_has_any_permission(user, permissions)

    _ErpPermission.__name__ = f"RequirePermissions_{'_'.join(permissions)}"
    return _ErpPermission


class HasActionPermissions(BasePermission):
    """Enforce per-action or per-method ERP permissions defined on the view."""

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False

        # Let APIView handle disallowed HTTP verbs with 405 Method Not Allowed cleanly.
        allowed_methods = getattr(view, "http_method_names", ())
        if request.method and allowed_methods and request.method.lower() not in allowed_methods:
            return True

        action = getattr(view, "action", None)
        permission_map: dict[str, tuple[str, ...]] = getattr(view, "action_permissions", {})
        required = permission_map.get(action or request.method, ())
        if not required:
            required = getattr(view, "required_permissions", ())
        if not required:
            return False
        return user_has_any_permission(user, required)


class IsOwnerOrSuperadmin(BasePermission):
    """Restrict access strictly to active Owner / Superadmin users."""

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and (user.is_superuser or getattr(user, "role", None) == UserRole.OWNER)
        )


def resolve_branch_scope(
    request: Request,
    *,
    requested_branch_id: str | None = None,
) -> UUID | None:
    """
    Validate requested branch access for the authenticated user.

    Returns:
        - `None` when global/all-branches scope is requested and permitted.
        - `UUID` of the target branch when scoped to a single authorized branch.
    Raises:
        - `ValidationError` if `requested_branch_id` is malformed.
        - `PermissionDenied` if the user lacks access to the requested branch or `'all'`.
    """
    user = request.user
    raw = requested_branch_id if requested_branch_id is not None else request.query_params.get("branch_id")
    if raw is not None:
        raw = str(raw).strip()

    if not raw or raw.lower() == "all":
        if getattr(user, "has_global_branch_access", False):
            return None
        authorized_ids = list(user.get_authorized_branch_ids())
        if not raw and len(authorized_ids) == 1:
            return authorized_ids[0]
        if raw and raw.lower() == "all":
            raise PermissionDenied("Only global Owner/Superadmin accounts can access all branches.")
        # Multiple explicit authorized branches without filter -> caller uses authorized_branch_ids
        return None

    try:
        branch_uuid = UUID(raw)
    except ValueError as exc:
        raise ValidationError({"branch_id": "Invalid branch UUID."}) from exc

    if not user.can_access_branch(branch_uuid):
        raise PermissionDenied("You do not have access to the requested branch.")
    return branch_uuid


def get_scoped_branch_ids(request: Request, *, requested_branch_id: str | None = None) -> set[UUID] | None:
    """
    Return `None` when unscoped (global owner viewing all branches), or a set of authorized branch UUIDs.
    """
    user = request.user
    raw = requested_branch_id if requested_branch_id is not None else request.query_params.get("branch_id")
    if raw is not None:
        raw = str(raw).strip()

    if raw and raw.lower() != "all":
        return {resolve_branch_scope(request, requested_branch_id=raw)}

    if raw and raw.lower() == "all" and not getattr(user, "has_global_branch_access", False):
        raise PermissionDenied("Only global Owner/Superadmin accounts can access all branches.")

    if getattr(user, "has_global_branch_access", False):
        return None

    return set(user.get_authorized_branch_ids())


def get_authorized_branches_queryset(user: Any):
    """Return active Branch queryset accessible to `user`."""
    from apps.branches.models import Branch

    if not user or not getattr(user, "is_active", False):
        return Branch.objects.none()
    if getattr(user, "has_global_branch_access", False):
        return Branch.objects.filter(is_active=True)
    return Branch.objects.filter(id__in=user.get_authorized_branch_ids(), is_active=True)
