import hashlib
import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import F
from django.http import HttpRequest
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import (
    BlacklistedToken,
    OutstandingToken,
)
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import PasswordResetToken, StaffProfile, User
from apps.accounts.rbac import UserRole, user_has_permission
from apps.core.audit import record_audit_log
from apps.core.exceptions import DomainError


def _hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def build_refresh_token_for_user(user: User) -> RefreshToken:
    """Issue a SimpleJWT refresh token carrying role, branch, and token_version claims."""
    refresh = RefreshToken.for_user(user)
    refresh["tv"] = user.token_version
    refresh["role"] = user.role
    refresh["branch_id"] = str(user.branch_id) if user.branch_id else None
    refresh["all_branches_access"] = user.has_global_branch_access
    return refresh


def blacklist_all_user_tokens(user: User) -> None:
    """Blacklist all unrevoked SimpleJWT outstanding tokens for the given user."""
    outstanding = OutstandingToken.objects.filter(user=user).exclude(
        id__in=BlacklistedToken.objects.values_list("token_id", flat=True)
    )
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=token) for token in outstanding],
        ignore_conflicts=True,
    )


def invalidate_user_sessions(user: User) -> None:
    """Increment token_version and blacklist all refresh tokens for immediate revocation."""
    User.objects.filter(pk=user.pk).update(token_version=F("token_version") + 1)
    user.refresh_from_db(fields=["token_version"])
    blacklist_all_user_tokens(user)


def authenticate_user(
    *,
    email: str,
    password: str,
    request: HttpRequest | None = None,
) -> tuple[User, str, str]:
    """Authenticate an ERP user by email and password, returning (user, refresh, access)."""
    normalized_email = (email or "").strip().lower()
    user = User.objects.select_related("branch").filter(email=normalized_email).first()

    if user is None or not user.check_password(password):
        record_audit_log(
            action="auth.login_failed",
            actor_email=normalized_email,
            target_type="user",
            target_id=str(user.id) if user else "",
            request=request,
            metadata={"reason": "invalid_credentials"},
        )
        raise AuthenticationFailed("Invalid email or password.")

    if not user.is_active:
        record_audit_log(
            action="auth.login_failed",
            actor=user,
            target_type="user",
            target_id=str(user.id),
            branch_id=user.branch_id,
            request=request,
            metadata={"reason": "account_inactive"},
        )
        raise DomainError(
            "User account is deactivated. Contact an administrator.",
            code="account_inactive",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    refresh = build_refresh_token_for_user(user)
    user.last_login = timezone.now()
    user.save(update_fields=["last_login", "updated_at"])

    record_audit_log(
        action="auth.login",
        actor=user,
        target_type="user",
        target_id=str(user.id),
        branch_id=user.branch_id,
        request=request,
        metadata={"role": user.role},
    )
    return user, str(refresh), str(refresh.access_token)


def refresh_user_token(*, raw_refresh: str) -> dict[str, str]:
    """Rotate/refresh a JWT ensuring the user remains active and token_version matches."""
    try:
        token = RefreshToken(raw_refresh)
    except TokenError as exc:
        raise AuthenticationFailed("Invalid or expired refresh token.") from exc

    user_id = token.get("user_id")
    user = User.objects.filter(pk=user_id).first()
    if user is None or not user.is_active:
        raise AuthenticationFailed("User account is inactive or missing.")

    if token.get("tv") != user.token_version:
        raise AuthenticationFailed("Session has been revoked. Please sign in again.")

    if settings.SIMPLE_JWT.get("BLACKLIST_AFTER_ROTATION"):
        try:
            token.blacklist()
        except TokenError:
            pass

    if settings.SIMPLE_JWT.get("ROTATE_REFRESH_TOKENS"):
        next_refresh = build_refresh_token_for_user(user)
        return {
            "access": str(next_refresh.access_token),
            "refresh": str(next_refresh),
        }

    return {"access": str(token.access_token)}


def logout_user(
    *,
    user: User,
    raw_refresh: str | None = None,
    all_sessions: bool = False,
    request: HttpRequest | None = None,
) -> None:
    """Log out by blacklisting the submitted refresh token and optionally all sessions."""
    with transaction.atomic():
        if raw_refresh:
            try:
                token = RefreshToken(raw_refresh)
            except TokenError as exc:
                raise DomainError(
                    "Invalid or already expired refresh token.",
                    code="invalid_refresh_token",
                    status_code=status.HTTP_400_BAD_REQUEST,
                ) from exc

            if str(token.get("user_id")) != str(user.id):
                raise DomainError(
                    "Refresh token does not belong to the authenticated user.",
                    code="token_ownership_mismatch",
                    status_code=status.HTTP_403_FORBIDDEN,
                )
            token.blacklist()

        if all_sessions:
            invalidate_user_sessions(user)

        record_audit_log(
            action="auth.logout",
            actor=user,
            target_type="user",
            target_id=str(user.id),
            branch_id=user.branch_id,
            request=request,
            metadata={"all_sessions": all_sessions},
        )


def change_user_password(
    *,
    user: User,
    current_password: str,
    new_password: str,
    request: HttpRequest | None = None,
) -> None:
    """Verify current password, update password, and revoke existing JWT sessions."""
    with transaction.atomic():
        locked_user = User.objects.select_for_update().get(pk=user.pk)
        if not locked_user.check_password(current_password):
            raise DomainError(
                "Current password is incorrect.",
                code="invalid_current_password",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if current_password == new_password:
            raise DomainError(
                "New password must differ from the current password.",
                code="password_reused",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        validate_password(new_password, locked_user)
        locked_user.set_password(new_password)
        locked_user.token_version += 1
        locked_user.save(update_fields=["password", "token_version", "updated_at"])
        blacklist_all_user_tokens(locked_user)

        record_audit_log(
            action="auth.password_changed",
            actor=locked_user,
            target_type="user",
            target_id=str(locked_user.id),
            branch_id=locked_user.branch_id,
            request=request,
        )


def request_password_reset(*, email: str, request: HttpRequest | None = None) -> None:
    """Create a single-use password reset token and email it if an active account matches."""
    normalized_email = (email or "").strip().lower()
    user = User.objects.filter(email=normalized_email, is_active=True).first()
    if user is None:
        return

    now = timezone.now()
    timeout_minutes = getattr(settings, "PASSWORD_RESET_TIMEOUT_MINUTES", 30)
    raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_reset_token(raw_token)

    with transaction.atomic():
        PasswordResetToken.objects.filter(user=user, used_at__isnull=True).update(used_at=now)
        PasswordResetToken.objects.create(
            user=user,
            token_hash=token_hash,
            expires_at=now + timedelta(minutes=timeout_minutes),
        )
        record_audit_log(
            action="auth.password_reset_requested",
            actor=user,
            target_type="user",
            target_id=str(user.id),
            branch_id=user.branch_id,
            request=request,
        )

    send_mail(
        subject="SEASON CAKE ERP — Password Reset Request",
        message=(
            f"Hello {user.full_name},\n\n"
            f"Use this one-time password reset token within {timeout_minutes} minutes:\n"
            f"{raw_token}\n\n"
            "If you did not request a password reset, ignore this message."
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=False,
    )


def confirm_password_reset(
    *,
    raw_token: str,
    new_password: str,
    request: HttpRequest | None = None,
) -> None:
    """Validate single-use reset token, update password, and revoke active sessions."""
    token_hash = _hash_reset_token((raw_token or "").strip())
    now = timezone.now()

    with transaction.atomic():
        reset_record = (
            PasswordResetToken.objects.select_for_update(of=("self",))
            .select_related("user")
            .filter(token_hash=token_hash)
            .first()
        )
        if (
            reset_record is None
            or reset_record.used_at is not None
            or reset_record.expires_at <= now
        ):
            raise DomainError(
                "Password reset token is invalid or has expired.",
                code="invalid_reset_token",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        user = User.objects.select_for_update().get(pk=reset_record.user_id)
        if not user.is_active:
            raise DomainError(
                "User account is deactivated.",
                code="account_inactive",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        validate_password(new_password, user)
        user.set_password(new_password)
        user.token_version += 1
        user.save(update_fields=["password", "token_version", "updated_at"])

        reset_record.used_at = now
        reset_record.save(update_fields=["used_at"])
        blacklist_all_user_tokens(user)

        record_audit_log(
            action="auth.password_reset_confirmed",
            actor=user,
            target_type="user",
            target_id=str(user.id),
            branch_id=user.branch_id,
            request=request,
        )


def _assert_actor_can_manage_target(
    *,
    actor: User,
    target: User | None = None,
    requested_role: str | None = None,
    requested_all_branches: bool | None = None,
    requested_branch_id: Any = None,
    requested_authorized_branch_ids: list[Any] | None = None,
    modifying_permissions: bool = False,
) -> None:
    """Enforce privilege-escalation and branch-scoping guards on user management."""
    is_owner = actor.is_owner_or_superadmin

    if target is not None and target.is_owner_or_superadmin and not is_owner:
        raise PermissionDenied("Only Superadmin / Owner accounts can manage Owner accounts.")

    if requested_role == UserRole.OWNER and not is_owner:
        raise PermissionDenied("Only Superadmin / Owner accounts can assign the Owner role.")

    if requested_all_branches and requested_role and requested_role != UserRole.OWNER:
        raise DomainError(
            "Only Superadmin / Owner accounts can have global all-branches access.",
            code="invalid_branch_access",
        )

    if requested_all_branches and not is_owner:
        raise PermissionDenied("Only Superadmin / Owner accounts can grant global branch access.")

    if modifying_permissions and not user_has_permission(actor, "permissions.manage"):
        raise PermissionDenied("You do not have permission to modify user permissions.")

    if not actor.has_global_branch_access:
        if requested_branch_id and not actor.can_access_branch(requested_branch_id):
            raise PermissionDenied("Cannot assign a user to a branch outside your authorization.")
        if requested_authorized_branch_ids:
            for branch_id in requested_authorized_branch_ids:
                if not actor.can_access_branch(branch_id):
                    raise PermissionDenied(
                        "Cannot authorize a branch outside your own authorized branches."
                    )
        if target is not None:
            target_branches = set(target.authorized_branches.values_list("id", flat=True))
            if target.branch_id:
                target_branches.add(target.branch_id)
            actor_branches = actor.get_authorized_branch_ids()
            if target.all_branches_access or not target_branches or not target_branches.issubset(actor_branches):
                raise PermissionDenied("Target user belongs to a branch outside your authorization.")


def _assert_not_last_active_owner(target: User) -> None:
    if target.role == UserRole.OWNER and target.is_active:
        remaining_owners = (
            User.objects.select_for_update()
            .filter(role=UserRole.OWNER, is_active=True)
            .exclude(pk=target.pk)
            .count()
        )
        if remaining_owners == 0:
            raise DomainError(
                "At least one active Superadmin / Owner account must remain.",
                code="last_active_owner",
                status_code=status.HTTP_400_BAD_REQUEST,
            )


def create_erp_user(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> User:
    """Create a new ERP user with validated role, branch scope, and audit record."""
    password = validated_data.pop("password")
    authorized_branches = validated_data.pop("authorized_branches", [])
    branch = validated_data.get("branch")
    role = validated_data.get("role", UserRole.CASHIER)
    all_branches_access = validated_data.get("all_branches_access")

    if all_branches_access is None:
        all_branches_access = role == UserRole.OWNER and not authorized_branches and branch is None
    validated_data["all_branches_access"] = bool(all_branches_access)

    modifying_permissions = bool(
        validated_data.get("granted_permissions") or validated_data.get("revoked_permissions")
    )
    _assert_actor_can_manage_target(
        actor=actor,
        requested_role=role,
        requested_all_branches=validated_data["all_branches_access"],
        requested_branch_id=branch.id if branch else None,
        requested_authorized_branch_ids=[b.id for b in authorized_branches],
        modifying_permissions=modifying_permissions,
    )

    with transaction.atomic():
        try:
            validate_password(password)
            user = User.objects.create_user(password=password, **validated_data)
        except DjangoValidationError as exc:
            raise DomainError(
                "User validation failed.",
                code="validation_error",
                details=exc.message_dict if hasattr(exc, "message_dict") else exc.messages,
            ) from exc

        if authorized_branches:
            user.authorized_branches.set(authorized_branches)

        record_audit_log(
            action="user.created",
            actor=actor,
            target_type="user",
            target_id=str(user.id),
            branch_id=user.branch_id,
            request=request,
            metadata={
                "email": user.email,
                "role": user.role,
                "is_active": user.is_active,
            },
        )
        return user


def update_erp_user(
    *,
    actor: User,
    target: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> User:
    """Update an existing ERP user, enforcing RBAC, last-owner, and audit invariants."""
    with transaction.atomic():
        locked_target = User.objects.select_for_update().get(pk=target.pk)
        next_role = validated_data.get("role", locked_target.role)
        next_active = validated_data.get("is_active", locked_target.is_active)
        if next_role != UserRole.OWNER and "all_branches_access" not in validated_data:
            validated_data["all_branches_access"] = False
        next_all_branches = validated_data.get(
            "all_branches_access",
            locked_target.all_branches_access,
        )
        next_branch = validated_data.get("branch", locked_target.branch)
        authorized_branches = validated_data.pop("authorized_branches", None)
        new_password = validated_data.pop("password", None)

        modifying_permissions = (
            "granted_permissions" in validated_data or "revoked_permissions" in validated_data
        )
        _assert_actor_can_manage_target(
            actor=actor,
            target=locked_target,
            requested_role=next_role,
            requested_all_branches=next_all_branches,
            requested_branch_id=next_branch.id if next_branch else None,
            requested_authorized_branch_ids=(
                [b.id for b in authorized_branches] if authorized_branches is not None else None
            ),
            modifying_permissions=modifying_permissions,
        )

        if actor.id == locked_target.id and next_active is False:
            raise DomainError(
                "You cannot deactivate your own currently signed-in account.",
                code="cannot_deactivate_self",
            )

        if next_role != UserRole.OWNER or not next_active:
            _assert_not_last_active_owner(locked_target)

        if next_role != UserRole.OWNER:
            validated_data["all_branches_access"] = False

        changed_fields: list[str] = []
        for field, value in validated_data.items():
            if getattr(locked_target, field) != value:
                setattr(locked_target, field, value)
                changed_fields.append(field)

        if new_password:
            validate_password(new_password, locked_target)
            locked_target.set_password(new_password)
            locked_target.token_version += 1
            changed_fields.append("password")

        if locked_target.is_active is False and "is_active" in changed_fields:
            locked_target.token_version += 1

        try:
            locked_target.full_clean(exclude=["password"])
        except DjangoValidationError as exc:
            raise DomainError(
                "User validation failed.",
                code="validation_error",
                details=exc.message_dict if hasattr(exc, "message_dict") else exc.messages,
            ) from exc

        locked_target.save()
        if authorized_branches is not None:
            locked_target.authorized_branches.set(authorized_branches)
            changed_fields.append("authorized_branches")

        if new_password or ("is_active" in changed_fields and not locked_target.is_active):
            blacklist_all_user_tokens(locked_target)

        action = "user.permissions_updated" if modifying_permissions else "user.updated"
        record_audit_log(
            action=action,
            actor=actor,
            target_type="user",
            target_id=str(locked_target.id),
            branch_id=locked_target.branch_id,
            request=request,
            metadata={"changed_fields": changed_fields, "role": locked_target.role},
        )
        return locked_target


def set_user_active_status(
    *,
    actor: User,
    target: User,
    is_active: bool,
    request: HttpRequest | None = None,
) -> User:
    """Activate or deactivate a user account and revoke tokens when deactivating."""
    with transaction.atomic():
        locked_target = User.objects.select_for_update().get(pk=target.pk)
        _assert_actor_can_manage_target(actor=actor, target=locked_target)

        if not is_active:
            if actor.id == locked_target.id:
                raise DomainError(
                    "You cannot deactivate your own currently signed-in account.",
                    code="cannot_deactivate_self",
                )
            _assert_not_last_active_owner(locked_target)

        if locked_target.is_active != is_active:
            locked_target.is_active = is_active
            if not is_active:
                locked_target.token_version += 1
            locked_target.save(update_fields=["is_active", "token_version", "updated_at"])

        if not is_active:
            blacklist_all_user_tokens(locked_target)

        record_audit_log(
            action="user.activated" if is_active else "user.deactivated",
            actor=actor,
            target_type="user",
            target_id=str(locked_target.id),
            branch_id=locked_target.branch_id,
            request=request,
            metadata={"email": locked_target.email},
        )
        return locked_target


def delete_erp_user(
    *,
    actor: User,
    target: User,
    request: HttpRequest | None = None,
) -> None:
    """Delete a user account after enforcing self-delete, RBAC, and last-owner guards."""
    with transaction.atomic():
        locked_target = User.objects.select_for_update().get(pk=target.pk)
        _assert_actor_can_manage_target(actor=actor, target=locked_target)

        if actor.id == locked_target.id:
            raise DomainError(
                "You cannot delete your own currently signed-in account.",
                code="cannot_delete_self",
            )
        _assert_not_last_active_owner(locked_target)

        target_id = str(locked_target.id)
        target_email = locked_target.email
        target_branch_id = locked_target.branch_id
        blacklist_all_user_tokens(locked_target)
        locked_target.delete()

        record_audit_log(
            action="user.deleted",
            actor=actor,
            target_type="user",
            target_id=target_id,
            branch_id=target_branch_id,
            request=request,
            metadata={"email": target_email},
        )


def assign_user_branch_and_role(
    *,
    actor: User,
    target: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> User:
    """Assign branch scope and role to an ERP user atomically."""
    update_payload = dict(validated_data)
    with transaction.atomic():
        locked = User.objects.select_for_update().get(pk=target.pk)
        next_role = update_payload.get("role", locked.role)
        if next_role != UserRole.OWNER and "all_branches_access" not in update_payload:
            update_payload["all_branches_access"] = False
        next_all_branches = update_payload.get("all_branches_access", locked.all_branches_access)
        next_branch = update_payload.get("branch", locked.branch)
        authorized_branches = update_payload.pop("authorized_branches", None)

        _assert_actor_can_manage_target(
            actor=actor,
            target=locked,
            requested_role=next_role,
            requested_all_branches=next_all_branches,
            requested_branch_id=next_branch.id if next_branch else None,
            requested_authorized_branch_ids=(
                [b.id for b in authorized_branches] if authorized_branches is not None else None
            ),
        )
        if next_role != UserRole.OWNER:
            _assert_not_last_active_owner(locked)

        for field, value in update_payload.items():
            setattr(locked, field, value)
        locked.full_clean(exclude=["password"])
        locked.save()
        if authorized_branches is not None:
            locked.authorized_branches.set(authorized_branches)

        record_audit_log(
            action="user.branch_assigned",
            actor=actor,
            target_type="user",
            target_id=str(locked.id),
            branch_id=locked.branch_id,
            request=request,
            metadata={
                "role": locked.role,
                "branch_id": str(locked.branch_id) if locked.branch_id else None,
                "all_branches_access": locked.all_branches_access,
            },
        )
        return locked


def _assert_staff_branch_access(actor: User, branch_id: Any) -> None:
    if not actor.has_global_branch_access and not actor.can_access_branch(branch_id):
        raise PermissionDenied("Cannot manage staff profiles outside your authorized branches.")


def create_staff_profile(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> StaffProfile:
    """Create a branch-scoped staff profile inside a database transaction."""
    branch = validated_data["branch"]
    _assert_staff_branch_access(actor, branch.id)
    linked_user = validated_data.get("user")
    if linked_user and not linked_user.can_access_branch(branch.id) and not linked_user.has_global_branch_access:
        raise DomainError(
            "Linked user account does not have access to this branch.",
            code="user_branch_mismatch",
        )

    with transaction.atomic():
        profile = StaffProfile.objects.create(
            **validated_data,
            last_updated_date=timezone.localdate(),
        )
        record_audit_log(
            action="staff_profile.created",
            actor=actor,
            target_type="staff_profile",
            target_id=str(profile.id),
            branch=branch,
            request=request,
            metadata={"full_name": profile.full_name, "role": profile.role},
        )
        return profile


def update_staff_profile(
    *,
    actor: User,
    profile: StaffProfile,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> StaffProfile:
    """Update a staff profile while enforcing branch isolation."""
    _assert_staff_branch_access(actor, profile.branch_id)
    next_branch = validated_data.get("branch", profile.branch)
    _assert_staff_branch_access(actor, next_branch.id)
    next_user = validated_data.get("user", profile.user)
    if next_user and not next_user.can_access_branch(next_branch.id) and not next_user.has_global_branch_access:
        raise DomainError(
            "Linked user account does not have access to this branch.",
            code="user_branch_mismatch",
        )

    with transaction.atomic():
        locked = StaffProfile.objects.select_for_update().get(pk=profile.pk)
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.last_updated_date = timezone.localdate()
        locked.save()

        record_audit_log(
            action="staff_profile.updated",
            actor=actor,
            target_type="staff_profile",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"full_name": locked.full_name, "role": locked.role},
        )
        return locked


def update_staff_attendance(
    *,
    actor: User,
    profile: StaffProfile,
    today_status: str,
    rest_day: str | None = None,
    request: HttpRequest | None = None,
) -> StaffProfile:
    """Record daily attendance or weekly rest-day update for a branch staff member."""
    _assert_staff_branch_access(actor, profile.branch_id)
    with transaction.atomic():
        locked = StaffProfile.objects.select_for_update().get(pk=profile.pk)
        locked.today_status = today_status
        if rest_day:
            locked.rest_day = rest_day
        locked.last_updated_date = timezone.localdate()
        locked.save(update_fields=["today_status", "rest_day", "last_updated_date", "updated_at"])

        record_audit_log(
            action="staff_profile.attendance_updated",
            actor=actor,
            target_type="staff_profile",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"today_status": locked.today_status, "rest_day": locked.rest_day},
        )
        return locked


def delete_staff_profile(
    *,
    actor: User,
    profile: StaffProfile,
    request: HttpRequest | None = None,
) -> None:
    """Remove a staff profile after checking branch isolation."""
    _assert_staff_branch_access(actor, profile.branch_id)
    with transaction.atomic():
        locked = StaffProfile.objects.select_for_update().get(pk=profile.pk)
        profile_id = str(locked.id)
        full_name = locked.full_name
        branch_id = locked.branch_id
        locked.delete()

        record_audit_log(
            action="staff_profile.deleted",
            actor=actor,
            target_type="staff_profile",
            target_id=profile_id,
            branch_id=branch_id,
            request=request,
            metadata={"full_name": full_name},
        )
