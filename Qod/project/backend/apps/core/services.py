from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.http import HttpRequest
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch
from apps.branches.services import get_or_create_branch_settings
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.core.models import (
    BusinessSettings,
    Notification,
    NotificationCategory,
    NotificationPreference,
    NotificationRead,
    NotificationUrgency,
)


def get_or_create_business_settings() -> BusinessSettings:
    """Return the global BusinessSettings singleton, creating it with defaults if missing."""
    obj, _ = BusinessSettings.objects.get_or_create(singleton_key="default")
    return obj


def update_business_settings(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> BusinessSettings:
    """Atomically update global BusinessSettings and record an immutable audit entry."""
    for field in (
        "default_daily_target_etb",
        "default_minimum_deposit_percent",
        "default_max_staff_discount_percent",
        "default_tax_rate_percent",
    ):
        if field in validated_data and validated_data[field] is not None:
            validated_data[field] = quantize_etb(validated_data[field])

    with transaction.atomic():
        settings_obj, _ = BusinessSettings.objects.select_for_update().get_or_create(
            singleton_key="default"
        )
        for field, value in validated_data.items():
            setattr(settings_obj, field, value)
        settings_obj.updated_by = actor
        settings_obj.save()

        record_audit_log(
            action="core.business_settings_updated",
            actor=actor,
            target_type="business_settings",
            target_id=str(settings_obj.id),
            request=request,
            metadata={"updated_fields": sorted(validated_data.keys())},
        )
        return settings_obj


def get_or_create_notification_preference(user: User) -> NotificationPreference:
    """Return per-user NotificationPreference, creating defaults on first access."""
    pref, _ = NotificationPreference.objects.get_or_create(user=user)
    return pref


def update_notification_preference(
    *,
    user: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> NotificationPreference:
    """Update authenticated user's notification category/sound preferences with audit logging."""
    with transaction.atomic():
        pref, _ = NotificationPreference.objects.select_for_update().get_or_create(user=user)
        for field, value in validated_data.items():
            setattr(pref, field, value)
        pref.save()

        record_audit_log(
            action="core.notification_preferences_updated",
            actor=user,
            target_type="notification_preference",
            target_id=str(pref.id),
            branch_id=user.branch_id,
            request=request,
            metadata={"updated_fields": sorted(validated_data.keys())},
        )
        return pref


def _category_alerts_enabled(*, branch: Branch | None, category: str) -> bool:
    biz = get_or_create_business_settings()
    if category == NotificationCategory.LOW_STOCK:
        if not biz.enable_low_stock_alerts:
            return False
        if branch is not None and not get_or_create_branch_settings(branch).enable_low_stock_alerts:
            return False
    elif category == NotificationCategory.ORDER:
        if not biz.enable_order_alerts:
            return False
        if branch is not None and not get_or_create_branch_settings(branch).enable_order_alerts:
            return False
    elif category == NotificationCategory.PRODUCTION:
        if not biz.enable_production_alerts:
            return False
        if branch is not None and not get_or_create_branch_settings(branch).enable_production_alerts:
            return False
    return True


def create_notification(
    *,
    category: str,
    title: str,
    message: str,
    urgency: str = NotificationUrgency.NORMAL,
    branch: Branch | None = None,
    secondary_branch: Branch | None = None,
    target_route: str = "",
    target_roles: list[str] | tuple[str, ...] | None = None,
    target_type: str = "",
    target_id: str = "",
    actor: User | None = None,
    metadata: dict[str, Any] | None = None,
) -> Notification | None:
    """Create a branch- and role-targeted notification when alerts are enabled."""
    if not _category_alerts_enabled(branch=branch, category=category):
        return None

    roles_list = list(target_roles) if target_roles is not None else [UserRole.OWNER, UserRole.MANAGER]
    actor_name = getattr(actor, "full_name", "") if actor else ""

    return Notification.objects.create(
        branch=branch,
        secondary_branch=secondary_branch,
        category=category,
        urgency=urgency,
        title=title[:150],
        message=message,
        target_route=target_route[:255],
        target_roles=roles_list,
        target_type=target_type[:64],
        target_id=str(target_id)[:64] if target_id else "",
        actor=actor if getattr(actor, "pk", None) else None,
        actor_name=actor_name[:150],
        metadata=metadata or {},
    )


def notify_low_stock_if_needed(
    *,
    stock: Any,
    stock_kind: str,
    actor: User | None = None,
    previous_quantity: Decimal | None = None,
) -> Notification | None:
    """Trigger an urgent low-stock notification when stock is at or below reorder threshold."""
    qty = quantize_qty(stock.quantity)
    reorder_level = quantize_qty(stock.effective_reorder_level)
    if qty > reorder_level:
        return None

    crossed_threshold = previous_quantity is None or quantize_qty(previous_quantity) > reorder_level
    if not crossed_threshold:
        recent_exists = Notification.objects.filter(
            category=NotificationCategory.LOW_STOCK,
            branch=stock.branch,
            target_id=str(stock.id),
            created_at__gte=timezone.now() - timedelta(hours=12),
        ).exists()
        if recent_exists:
            return None

    if stock_kind == "raw_material_stock":
        item_label = stock.material.name
        sku = stock.material.sku
        unit_code = stock.material.unit.code
    else:
        item_label = f"{stock.product.name} ({stock.variant.name})"
        sku = stock.variant.sku
        unit_code = stock.product.unit.code

    title = (
        f"Out of stock: {item_label}"
        if qty <= Decimal("0.000")
        else f"Low stock alert: {item_label}"
    )
    message = (
        f"{item_label} ({sku}) at {stock.branch.code} is {qty} {unit_code} "
        f"(reorder threshold: {reorder_level} {unit_code})."
    )
    return create_notification(
        category=NotificationCategory.LOW_STOCK,
        urgency=NotificationUrgency.URGENT,
        title=title,
        message=message,
        branch=stock.branch,
        target_route="/bms/inventory",
        target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.INVENTORY_STAFF],
        target_type=stock_kind,
        target_id=str(stock.id),
        actor=actor,
        metadata={
            "branch_code": stock.branch.code,
            "sku": sku,
            "quantity": str(qty),
            "reorder_level": str(reorder_level),
        },
    )


def _notification_visible_to_role(notification: Notification, user: User) -> bool:
    if user.is_owner_or_superadmin:
        return True
    roles = notification.target_roles or []
    return not roles or user.role in roles


def get_visible_notifications_queryset(
    *,
    user: User,
    scoped_branch_ids: set | None,
    include_muted: bool = False,
):
    """Build branch-, role-, and preference-scoped Notification queryset annotated with `is_read`."""
    qs = Notification.objects.select_related("branch", "secondary_branch", "actor")

    if scoped_branch_ids is not None:
        qs = qs.filter(
            Q(branch_id__in=scoped_branch_ids)
            | Q(secondary_branch_id__in=scoped_branch_ids)
            | Q(branch__isnull=True)
        )

    if not include_muted:
        pref = get_or_create_notification_preference(user)
        disabled_cats: list[str] = []
        if not pref.enable_low_stock:
            disabled_cats.append(NotificationCategory.LOW_STOCK)
        if not pref.enable_order:
            disabled_cats.append(NotificationCategory.ORDER)
        if not pref.enable_production:
            disabled_cats.append(NotificationCategory.PRODUCTION)
        if not pref.enable_system:
            disabled_cats.append(NotificationCategory.SYSTEM)
        if disabled_cats:
            qs = qs.exclude(category__in=disabled_cats)
        if pref.urgent_only:
            qs = qs.filter(urgency=NotificationUrgency.URGENT)

    if not user.is_owner_or_superadmin:
        allowed_ids = [
            notif.id
            for notif in qs
            if _notification_visible_to_role(notif, user)
        ]
        qs = qs.filter(id__in=allowed_ids)

    read_subquery = NotificationRead.objects.filter(
        notification=OuterRef("pk"),
        user=user,
    )
    return qs.annotate(is_read=Exists(read_subquery))


def assert_notification_access(*, user: User, notification: Notification) -> None:
    if not user.has_global_branch_access:
        has_branch = notification.branch_id is None or user.can_access_branch(notification.branch_id)
        has_secondary = (
            notification.secondary_branch_id is not None
            and user.can_access_branch(notification.secondary_branch_id)
        )
        if not (has_branch or has_secondary):
            raise PermissionDenied("You do not have access to this branch's notifications.")
    if not _notification_visible_to_role(notification, user):
        raise PermissionDenied("This notification is not targeted to your role.")


def mark_notification_read(
    *,
    user: User,
    notification: Notification,
    request: HttpRequest | None = None,
) -> Notification:
    assert_notification_access(user=user, notification=notification)
    with transaction.atomic():
        _, created = NotificationRead.objects.get_or_create(notification=notification, user=user)
        if created:
            record_audit_log(
                action="core.notification_read",
                actor=user,
                target_type="notification",
                target_id=str(notification.id),
                branch=notification.branch,
                request=request,
            )
    return notification


def mark_all_notifications_read(
    *,
    user: User,
    scoped_branch_ids: set | None,
    category: str | None = None,
    request: HttpRequest | None = None,
) -> int:
    qs = get_visible_notifications_queryset(
        user=user,
        scoped_branch_ids=scoped_branch_ids,
        include_muted=True,
    ).filter(is_read=False)
    if category:
        if category not in NotificationCategory.values:
            raise DomainError("Invalid notification category.", code="invalid_category")
        qs = qs.filter(category=category)

    unread_list = list(qs)
    if not unread_list:
        return 0

    with transaction.atomic():
        NotificationRead.objects.bulk_create(
            [NotificationRead(notification=item, user=user) for item in unread_list],
            ignore_conflicts=True,
        )
        record_audit_log(
            action="core.notifications_marked_all_read",
            actor=user,
            target_type="notification",
            request=request,
            metadata={"marked_count": len(unread_list), "category": category},
        )
    return len(unread_list)


def notify_upcoming_birthday_if_needed(
    *,
    customer: Any,
    actor: User | None = None,
) -> Notification | None:
    """Emit a daily reminder notification when a loyal customer's birthday is within their reminder window."""
    if not customer.is_loyal or not customer.is_active or customer.birthday is None:
        return None
    today = timezone.localdate()
    days = customer.days_until_birthday(today)
    if days is None or days > customer.birthday_reminder_days:
        return None

    already_sent_today = Notification.objects.filter(
        category=NotificationCategory.SYSTEM,
        target_type="customer_birthday",
        target_id=str(customer.id),
        created_at__date=today,
    ).exists()
    if already_sent_today:
        return None

    if days == 0:
        title = f"Birthday today: {customer.name}"
        when_text = "is today"
        urgency = NotificationUrgency.URGENT
    elif days == 1:
        title = f"Birthday tomorrow: {customer.name}"
        when_text = "is tomorrow"
        urgency = NotificationUrgency.URGENT
    else:
        title = f"Upcoming birthday ({days}d): {customer.name}"
        when_text = f"is in {days} days"
        urgency = NotificationUrgency.NORMAL

    phone_text = f" · {customer.phone}" if customer.phone else ""
    message = (
        f"Loyal customer {customer.name}'s birthday ({customer.birthday.strftime('%b %d')}) "
        f"{when_text}{phone_text}. Prepare a birthday greeting or giveaway."
    )
    return create_notification(
        category=NotificationCategory.SYSTEM,
        urgency=urgency,
        title=title,
        message=message,
        branch=customer.branch,
        target_route="/bms/customers?tab=birthdays",
        target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER],
        target_type="customer_birthday",
        target_id=str(customer.id),
        actor=actor,
        metadata={
            "birthday": customer.birthday.isoformat(),
            "days_until_birthday": days,
            "reminder_days": customer.birthday_reminder_days,
        },
    )


def scan_operational_alerts(
    *,
    actor: User,
    scoped_branch_ids: set | None,
    request: HttpRequest | None = None,
) -> dict[str, int]:
    """Scan current low-stock balances, overdue active orders, and loyal customer birthdays."""
    from apps.inventory.models import FinishedProductStock, RawMaterialStock
    from apps.orders.models import Customer, CustomerOrder, OrderStatus

    raw_qs = RawMaterialStock.objects.select_related("branch", "material", "material__unit").filter(
        branch__is_active=True, material__is_active=True
    )
    fin_qs = FinishedProductStock.objects.select_related(
        "branch", "product", "product__unit", "variant"
    ).filter(branch__is_active=True, product__is_active=True, variant__is_active=True)
    order_qs = CustomerOrder.objects.select_related("branch", "production_branch").exclude(
        status__in=(OrderStatus.FULFILLED, OrderStatus.CANCELLED)
    )
    customer_qs = Customer.objects.select_related("branch").filter(
        is_active=True,
        is_loyal=True,
        birthday__isnull=False,
    )

    if scoped_branch_ids is not None:
        raw_qs = raw_qs.filter(branch_id__in=scoped_branch_ids)
        fin_qs = fin_qs.filter(branch_id__in=scoped_branch_ids)
        order_qs = order_qs.filter(
            Q(branch_id__in=scoped_branch_ids) | Q(production_branch_id__in=scoped_branch_ids)
        )
        customer_qs = customer_qs.filter(
            Q(branch_id__in=scoped_branch_ids) | Q(branch__isnull=True)
        )

    created_low_stock = 0
    created_overdue = 0
    created_birthdays = 0

    for st in raw_qs:
        if st.is_low_stock and notify_low_stock_if_needed(
            stock=st, stock_kind="raw_material_stock", actor=actor
        ):
            created_low_stock += 1

    for st in fin_qs:
        if st.is_low_stock and notify_low_stock_if_needed(
            stock=st, stock_kind="finished_product_stock", actor=actor
        ):
            created_low_stock += 1

    for order in order_qs:
        if order.is_overdue:
            recent = Notification.objects.filter(
                category=NotificationCategory.ORDER,
                target_type="customer_order",
                target_id=str(order.id),
                urgency=NotificationUrgency.URGENT,
                created_at__gte=timezone.now() - timedelta(hours=12),
            ).exists()
            if not recent and create_notification(
                category=NotificationCategory.ORDER,
                urgency=NotificationUrgency.URGENT,
                title=f"Overdue order: {order.reference}",
                message=f"Order {order.reference} ({order.customer_name}) has passed its deadline.",
                branch=order.branch,
                secondary_branch=order.production_branch,
                target_route=f"/bms/orders/{order.id}",
                target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.PRODUCTION_STAFF],
                target_type="customer_order",
                target_id=str(order.id),
                actor=actor,
                metadata={"reference": order.reference, "status": order.status},
            ):
                created_overdue += 1

    for customer in customer_qs:
        if notify_upcoming_birthday_if_needed(customer=customer, actor=actor):
            created_birthdays += 1

    record_audit_log(
        action="core.operational_alerts_scanned",
        actor=actor,
        target_type="notification",
        request=request,
        metadata={
            "low_stock_alerts_created": created_low_stock,
            "overdue_order_alerts_created": created_overdue,
            "birthday_alerts_created": created_birthdays,
        },
    )
    return {
        "low_stock_alerts_created": created_low_stock,
        "overdue_order_alerts_created": created_overdue,
        "birthday_alerts_created": created_birthdays,
    }
