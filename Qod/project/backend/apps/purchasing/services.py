from typing import Any

from django.db import transaction
from django.http import HttpRequest
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import User
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb
from apps.purchasing.models import Supplier


def _assert_supplier_branch_permission(actor: User, branch_id: Any) -> None:
    if branch_id is None:
        if not actor.has_global_branch_access:
            raise PermissionDenied("Only global Owner / Superadmin accounts can manage shared suppliers.")
    elif not actor.has_global_branch_access and not actor.can_access_branch(branch_id):
        raise PermissionDenied("You do not have access to suppliers for this branch.")


def create_supplier(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Supplier:
    branch = validated_data.get("branch")
    _assert_supplier_branch_permission(actor, branch.id if branch else None)
    if "balance_due_etb" in validated_data:
        validated_data["balance_due_etb"] = quantize_etb(validated_data["balance_due_etb"])

    with transaction.atomic():
        supplier = Supplier.objects.create(**validated_data)
        record_audit_log(
            action="purchasing.supplier_created",
            actor=actor,
            target_type="supplier",
            target_id=str(supplier.id),
            branch=branch,
            request=request,
            metadata={"name": supplier.name},
        )
        return supplier


def update_supplier(
    *,
    actor: User,
    supplier: Supplier,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Supplier:
    _assert_supplier_branch_permission(actor, supplier.branch_id)
    next_branch = validated_data.get("branch", supplier.branch)
    _assert_supplier_branch_permission(actor, next_branch.id if next_branch else None)
    if "balance_due_etb" in validated_data:
        validated_data["balance_due_etb"] = quantize_etb(validated_data["balance_due_etb"])

    with transaction.atomic():
        locked = Supplier.objects.select_for_update().get(pk=supplier.pk)
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()
        record_audit_log(
            action="purchasing.supplier_updated",
            actor=actor,
            target_type="supplier",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"name": locked.name},
        )
        return locked


def delete_supplier(
    *,
    actor: User,
    supplier: Supplier,
    request: HttpRequest | None = None,
) -> None:
    _assert_supplier_branch_permission(actor, supplier.branch_id)
    with transaction.atomic():
        locked = Supplier.objects.select_for_update().get(pk=supplier.pk)
        sup_id = str(locked.id)
        sup_name = locked.name
        branch_id = locked.branch_id
        locked.delete()
        record_audit_log(
            action="purchasing.supplier_deleted",
            actor=actor,
            target_type="supplier",
            target_id=sup_id,
            branch_id=branch_id,
            request=request,
            metadata={"name": sup_name},
        )
