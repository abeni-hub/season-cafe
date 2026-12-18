from typing import Any

from django.db import transaction
from django.http import HttpRequest
from rest_framework import status

from apps.accounts.models import User
from apps.catalog.models import (
    PriceHistory,
    Product,
    ProductCategory,
    ProductVariant,
    UnitOfMeasure,
)
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb
from apps.core.exceptions import DomainError


def create_unit_of_measure(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> UnitOfMeasure:
    with transaction.atomic():
        unit = UnitOfMeasure.objects.create(**validated_data)
        record_audit_log(
            action="catalog.unit_created",
            actor=actor,
            target_type="unit_of_measure",
            target_id=str(unit.id),
            request=request,
            metadata={"code": unit.code},
        )
        return unit


def create_category(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> ProductCategory:
    with transaction.atomic():
        category = ProductCategory.objects.create(**validated_data)
        record_audit_log(
            action="catalog.category_created",
            actor=actor,
            target_type="product_category",
            target_id=str(category.id),
            request=request,
            metadata={"slug": category.slug},
        )
        return category


def update_category(
    *,
    actor: User,
    category: ProductCategory,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> ProductCategory:
    """Update an owner-managed product category and record an audit log entry."""
    with transaction.atomic():
        locked = ProductCategory.objects.select_for_update().get(pk=category.pk)
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()
        record_audit_log(
            action="catalog.category_updated",
            actor=actor,
            target_type="product_category",
            target_id=str(locked.id),
            request=request,
            metadata={"slug": locked.slug, "is_active": locked.is_active},
        )
        return locked


def delete_category(
    *,
    actor: User,
    category: ProductCategory,
    request: HttpRequest | None = None,
) -> None:
    """Delete an unused product category; fail with 409 if products reference it."""
    with transaction.atomic():
        locked = ProductCategory.objects.select_for_update().get(pk=category.pk)
        if locked.products.exists():
            raise DomainError(
                "Cannot delete a category that still has products. Deactivate it or move its products first.",
                code="category_in_use",
                status_code=status.HTTP_409_CONFLICT,
            )
        target_id = str(locked.id)
        slug = locked.slug
        locked.delete()
        record_audit_log(
            action="catalog.category_deleted",
            actor=actor,
            target_type="product_category",
            target_id=target_id,
            request=request,
            metadata={"slug": slug},
        )


def create_product(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Product:
    """Create a product and initialize its default variant if none are supplied."""
    variants_data = validated_data.pop("variants", None) or []
    validated_data["base_price_etb"] = quantize_etb(validated_data["base_price_etb"])
    if "cost_per_unit_etb" in validated_data:
        validated_data["cost_per_unit_etb"] = quantize_etb(validated_data["cost_per_unit_etb"])

    with transaction.atomic():
        product = Product.objects.create(**validated_data)
        if variants_data:
            has_default = any(v.get("is_default") for v in variants_data)
            for idx, v_data in enumerate(variants_data):
                v_payload = dict(v_data)
                v_payload["price_etb"] = quantize_etb(v_payload["price_etb"])
                if "cost_per_unit_etb" in v_payload:
                    v_payload["cost_per_unit_etb"] = quantize_etb(v_payload["cost_per_unit_etb"])
                if not has_default and idx == 0:
                    v_payload["is_default"] = True
                ProductVariant.objects.create(product=product, **v_payload)
        else:
            ProductVariant.objects.create(
                product=product,
                sku=f"{product.code}-std",
                name="Standard",
                name_am=product.name_am,
                price_etb=product.base_price_etb,
                cost_per_unit_etb=product.cost_per_unit_etb,
                prep_minutes=product.prep_minutes,
                is_default=True,
                is_active=product.is_active,
            )

        record_audit_log(
            action="catalog.product_created",
            actor=actor,
            target_type="product",
            target_id=str(product.id),
            request=request,
            metadata={"code": product.code, "price": str(product.base_price_etb)},
        )
        return product


def update_product(
    *,
    actor: User,
    product: Product,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Product:
    """Update product fields and record immutable PriceHistory if base_price_etb changes."""
    validated_data.pop("variants", None)
    if "base_price_etb" in validated_data:
        validated_data["base_price_etb"] = quantize_etb(validated_data["base_price_etb"])
    if "cost_per_unit_etb" in validated_data:
        validated_data["cost_per_unit_etb"] = quantize_etb(validated_data["cost_per_unit_etb"])

    with transaction.atomic():
        locked = Product.objects.select_for_update().get(pk=product.pk)
        old_price = locked.base_price_etb
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()

        if "base_price_etb" in validated_data and locked.base_price_etb != old_price:
            PriceHistory.objects.create(
                product=locked,
                variant=None,
                old_price_etb=old_price,
                new_price_etb=locked.base_price_etb,
                changed_by=actor,
            )
            default_variant = locked.variants.select_for_update().filter(is_default=True).first()
            if default_variant and default_variant.price_etb == old_price:
                default_variant.price_etb = locked.base_price_etb
                default_variant.save(update_fields=["price_etb", "updated_at"])

        record_audit_log(
            action="catalog.product_updated",
            actor=actor,
            target_type="product",
            target_id=str(locked.id),
            request=request,
            metadata={"code": locked.code},
        )
        return locked


def create_variant(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> ProductVariant:
    validated_data["price_etb"] = quantize_etb(validated_data["price_etb"])
    if "cost_per_unit_etb" in validated_data:
        validated_data["cost_per_unit_etb"] = quantize_etb(validated_data["cost_per_unit_etb"])

    with transaction.atomic():
        product = Product.objects.select_for_update().get(pk=validated_data["product"].pk)
        if validated_data.get("is_default"):
            ProductVariant.objects.filter(product=product, is_default=True).update(is_default=False)
        variant = ProductVariant.objects.create(**validated_data)
        record_audit_log(
            action="catalog.variant_created",
            actor=actor,
            target_type="product_variant",
            target_id=str(variant.id),
            request=request,
            metadata={"sku": variant.sku, "product": product.code},
        )
        return variant


def update_variant(
    *,
    actor: User,
    variant: ProductVariant,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> ProductVariant:
    if "price_etb" in validated_data:
        validated_data["price_etb"] = quantize_etb(validated_data["price_etb"])
    if "cost_per_unit_etb" in validated_data:
        validated_data["cost_per_unit_etb"] = quantize_etb(validated_data["cost_per_unit_etb"])

    with transaction.atomic():
        locked = ProductVariant.objects.select_for_update(of=("self",)).select_related("product").get(pk=variant.pk)
        old_price = locked.price_etb
        if validated_data.get("is_default"):
            ProductVariant.objects.filter(product=locked.product, is_default=True).exclude(
                pk=locked.pk
            ).update(is_default=False)
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()

        if "price_etb" in validated_data and locked.price_etb != old_price:
            PriceHistory.objects.create(
                product=locked.product,
                variant=locked,
                old_price_etb=old_price,
                new_price_etb=locked.price_etb,
                changed_by=actor,
            )

        record_audit_log(
            action="catalog.variant_updated",
            actor=actor,
            target_type="product_variant",
            target_id=str(locked.id),
            request=request,
            metadata={"sku": locked.sku},
        )
        return locked
