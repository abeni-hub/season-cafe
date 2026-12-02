from django.db import transaction
from django.utils import timezone

from apps.audit.services import actor_label, log_activity
from .errors import DomainError
from .models import BusinessSettings, CodeSequence, DepartmentNotification

CODE_STARTS = {
    "pos": 1000,
    "order": 2000,
    "inquiry": 3000,
    "po": 5000,
    "transfer": 6000,
    "batch": 7000,
    "batch_lot": 0,
    "mat_req": 0,
}
CODE_PREFIXES = {
    "pos": "POS",
    "order": "ORD",
    "inquiry": "INQ",
    "po": "PO",
    "transfer": "TRF",
    "batch": "BATCH",
    "batch_lot": "BAT",
    "mat_req": "REQ",
}


def next_sequence(key: str, prefix: str, start: int = 0, pad: int = 3) -> str:
    """Atomically reserve the next human-readable sequence value."""
    with transaction.atomic():
        sequence, _ = CodeSequence.objects.select_for_update().get_or_create(
            key=key, defaults={"value": start}
        )
        sequence.value += 1
        sequence.save(update_fields=["value"])
    return f"{prefix}-{str(sequence.value).zfill(pad)}"


def next_code(key: str, pad: int = 4) -> str:
    """Atomically reserve the next document code. Call inside an atomic block."""
    return next_sequence(key, CODE_PREFIXES[key], start=CODE_STARTS[key], pad=pad)


def get_settings() -> BusinessSettings:
    return BusinessSettings.load()


def require_non_empty(value, message: str) -> str:
    if value is None:
        raise DomainError(message)
    text = str(value).strip()
    if not text:
        raise DomainError(message)
    return text


def require_positive(value, message: str) -> None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise DomainError(message)
    if number <= 0:
        raise DomainError(message)


def activity(message: str, actor=None) -> None:
    log_activity(message=message, actor=actor, created_at=timezone.now())


def emit_notification(
    *,
    target_department: str,
    sender_department: str,
    title: str,
    message: str,
    kind: str = "info",
    reference_type: str = "",
    reference_id=None,
    reference_code: str = "",
    target_route: str = "",
) -> DepartmentNotification:
    return DepartmentNotification.objects.create(
        target_department=target_department,
        sender_department=sender_department,
        kind=kind,
        title=title[:160],
        message=message[:400],
        reference_type=reference_type,
        reference_id=reference_id,
        reference_code=reference_code[:40],
        target_route=target_route[:160],
    )


def mark_notification_read(*, notification_id, actor) -> DepartmentNotification:
    notif = DepartmentNotification.objects.filter(pk=notification_id).first()
    if notif is None:
        raise DomainError("Notification not found.")
    if not notif.is_read:
        notif.is_read = True
        notif.read_at = timezone.now()
        notif.read_by_label = actor_label(actor)
        notif.save(update_fields=["is_read", "read_at", "read_by_label"])
    return notif


def mark_all_notifications_read(*, departments: list[str], actor) -> int:
    qs = DepartmentNotification.objects.filter(is_read=False)
    if departments:
        qs = qs.filter(target_department__in=departments)
    return qs.update(
        is_read=True,
        read_at=timezone.now(),
        read_by_label=actor_label(actor),
    )
