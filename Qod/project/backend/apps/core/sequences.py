from django.db import transaction

from apps.core.models import SequenceCounter


def next_reference(prefix: str, *, default_start: int = 2400) -> str:
    """Generate the next sequential reference code (e.g. TRF-2401) safely inside a transaction."""
    clean_prefix = prefix.strip().upper()
    with transaction.atomic():
        counter, _ = SequenceCounter.objects.select_for_update().get_or_create(
            prefix=clean_prefix,
            defaults={"last_value": default_start},
        )
        counter.last_value += 1
        counter.save(update_fields=["last_value"])
        return f"{clean_prefix}-{counter.last_value}"
