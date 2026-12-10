from typing import Any

from django.http import HttpRequest

from apps.core.models import AuditLog


def get_client_ip(request: HttpRequest | None) -> str | None:
    """Extract client IP address from request headers safely."""
    if request is None:
        return None
    forwarded_for = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip() or None
    return request.META.get("REMOTE_ADDR") or None


def record_audit_log(
    *,
    action: str,
    actor: Any = None,
    actor_email: str = "",
    actor_name: str = "",
    target_type: str = "",
    target_id: str = "",
    branch: Any = None,
    branch_id: Any = None,
    request: HttpRequest | None = None,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    """Persist an audit log entry for an important user or system action."""
    resolved_email = actor_email or (getattr(actor, "email", "") if actor else "")
    resolved_name = actor_name or (getattr(actor, "full_name", "") if actor else "")
    resolved_branch_id = branch.id if branch is not None else branch_id
    user_agent = ""
    if request is not None:
        user_agent = str(request.META.get("HTTP_USER_AGENT", ""))[:255]

    return AuditLog.objects.create(
        actor=actor if getattr(actor, "pk", None) else None,
        actor_email=resolved_email[:254],
        actor_name=resolved_name[:150],
        action=action[:100],
        target_type=target_type[:64],
        target_id=str(target_id)[:64] if target_id else "",
        branch_id=resolved_branch_id,
        ip_address=get_client_ip(request),
        user_agent=user_agent,
        metadata=metadata or {},
    )
