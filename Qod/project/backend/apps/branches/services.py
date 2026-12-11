from typing import Any

from django.db import transaction
from django.http import HttpRequest

from apps.accounts.models import User
from apps.branches.models import Branch, BranchOperationalSettings
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty


def _default_branch_settings_from_business() -> dict[str, Any]:
    from apps.core.models import BusinessSettings

    biz = BusinessSettings.objects.filter(singleton_key="default").first()
    if biz is None:
        return {}
    return {
        "daily_target_etb": biz.default_daily_target_etb,
        "minimum_deposit_percent": biz.default_minimum_deposit_percent,
        "max_staff_discount_percent": biz.default_max_staff_discount_percent,
        "tax_rate_percent": biz.default_tax_rate_percent,
        "prices_include_tax": biz.prices_include_tax,
        "enable_low_stock_alerts": biz.enable_low_stock_alerts,
        "enable_order_alerts": biz.enable_order_alerts,
        "enable_production_alerts": biz.enable_production_alerts,
    }


def get_or_create_branch_settings(branch: Branch) -> BranchOperationalSettings:
    """Return existing operational settings for a branch, creating defaults if missing."""
    settings_obj = BranchOperationalSettings.objects.filter(branch=branch).first()
    if settings_obj is not None:
        return settings_obj
    defaults = _default_branch_settings_from_business()
    settings_obj, _ = BranchOperationalSettings.objects.get_or_create(
        branch=branch,
        defaults=defaults,
    )
    return settings_obj


def create_branch_with_settings(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Branch:
    """Create a branch and initialize its default operational settings atomically."""
    settings_data = validated_data.pop("operational_settings", None) or {}
    with transaction.atomic():
        branch = Branch.objects.create(**validated_data)
        settings_payload = _default_branch_settings_from_business()
        settings_payload.update(_normalize_settings_payload(settings_data))
        BranchOperationalSettings.objects.create(branch=branch, **settings_payload)

        record_audit_log(
            action="branch.created",
            actor=actor,
            target_type="branch",
            target_id=str(branch.id),
            branch=branch,
            request=request,
            metadata={"code": branch.code, "branch_type": branch.branch_type},
        )
        return branch


def update_branch_record(
    *,
    actor: User,
    branch: Branch,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Branch:
    """Update a branch record and log changed fields."""
    with transaction.atomic():
        locked = Branch.objects.select_for_update().get(pk=branch.pk)
        changed: list[str] = []
        for field, value in validated_data.items():
            if getattr(locked, field) != value:
                setattr(locked, field, value)
                changed.append(field)
        locked.save()
        get_or_create_branch_settings(locked)

        record_audit_log(
            action="branch.updated",
            actor=actor,
            target_type="branch",
            target_id=str(locked.id),
            branch=locked,
            request=request,
            metadata={"changed_fields": changed},
        )
        return locked


def _normalize_settings_payload(data: dict[str, Any]) -> dict[str, Any]:
    normalized = dict(data)
    if "daily_target_etb" in normalized:
        normalized["daily_target_etb"] = quantize_etb(normalized["daily_target_etb"])
    if "minimum_deposit_percent" in normalized:
        normalized["minimum_deposit_percent"] = quantize_etb(normalized["minimum_deposit_percent"])
    if "max_staff_discount_percent" in normalized:
        normalized["max_staff_discount_percent"] = quantize_etb(normalized["max_staff_discount_percent"])
    if "tax_rate_percent" in normalized:
        normalized["tax_rate_percent"] = quantize_etb(normalized["tax_rate_percent"])
    if "default_low_stock_threshold" in normalized:
        normalized["default_low_stock_threshold"] = quantize_qty(
            normalized["default_low_stock_threshold"]
        )
    return normalized


def update_branch_settings(
    *,
    actor: User,
    branch: Branch,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> BranchOperationalSettings:
    """Update branch operational settings inside a database transaction."""
    payload = _normalize_settings_payload(validated_data)
    with transaction.atomic():
        settings_obj, _ = BranchOperationalSettings.objects.select_for_update().get_or_create(
            branch=branch
        )
        changed: list[str] = []
        for field, value in payload.items():
            if getattr(settings_obj, field) != value:
                setattr(settings_obj, field, value)
                changed.append(field)
        settings_obj.save()

        record_audit_log(
            action="branch.settings_updated",
            actor=actor,
            target_type="branch_settings",
            target_id=str(settings_obj.id),
            branch=branch,
            request=request,
            metadata={"changed_fields": changed},
        )
        return settings_obj
