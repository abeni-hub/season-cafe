from django.db import IntegrityError, transaction
from django.utils.text import slugify

from apps.audit.services import actor_label, log_activity
from apps.core.errors import DomainError
from apps.core.services import require_non_empty
from apps.inventory.models import InventoryItem, ItemKind, Unit
from .models import Product, ProductCategory, ProductPriceHistory


def _unique_slug(name: str) -> str:
    base = slugify(name)[:70] or "product"
    candidate = base
    suffix = 2
    while Product.objects.filter(slug=candidate).exists():
        candidate = f"{base}-{suffix}"
        suffix += 1
    return candidate


def create_product(
    *,
    name: str,
    price_cents: int,
    category: str = ProductCategory.CAKES,
    unit: str = "piece",
    tagline: str = "",
    description: str = "",
    image_url: str = "",
    prep_minutes: int = 30,
    is_active: bool = True,
    is_published: bool = True,
    is_available: bool = True,
    actor=None,
) -> Product:
    clean_name = require_non_empty(name, "Product name is required.")
    if price_cents <= 0:
        raise DomainError("Selling price must be greater than zero.")
    if category not in dict(ProductCategory.choices):
        category = ProductCategory.OTHER
    if Product.objects.filter(name__iexact=clean_name).exists():
        raise DomainError(f"A product named '{clean_name}' already exists.")

    try:
        with transaction.atomic():
            sort_order = (Product.objects.count() + 1)
            product = Product.objects.create(
                name=clean_name,
                slug=_unique_slug(clean_name),
                category=category,
                unit=(unit or "piece").strip()[:24],
                tagline=(tagline or "").strip()[:200],
                description=(description or "").strip(),
                image_url=(image_url or "").strip(),
                price_cents=price_cents,
                prep_minutes=max(1, int(prep_minutes or 30)),
                is_active=bool(is_active),
                is_published=bool(is_published),
                is_available=bool(is_available),
                art_index=sort_order % 7,
                sort_order=sort_order,
            )
            inv_unit = unit.lower() if unit.lower() in dict(Unit.choices) else Unit.PCS
            fg_num = sort_order
            while InventoryItem.objects.filter(sku=f"FG-{str(fg_num).zfill(3)}").exists():
                fg_num += 1
            InventoryItem.objects.create(
                sku=f"FG-{str(fg_num).zfill(3)}",
                name=product.name,
                kind=ItemKind.FINISHED,
                unit=inv_unit,
                cost_per_unit_cents=0,
                reorder_level=2,
                product=product,
                is_active=bool(is_active),
            )
            log_activity(f"Product '{product.name}' created.", actor=actor)
    except IntegrityError:
        raise DomainError("Could not create product; ensure name and SKU are unique.")
    return product


def update_product(
    *,
    product_id,
    data: dict,
    actor=None,
) -> Product:
    with transaction.atomic():
        product = Product.objects.select_for_update().filter(pk=product_id).first()
        if product is None:
            raise DomainError("Product not found.")

        if "name" in data:
            clean_name = require_non_empty(data["name"], "Product name is required.")
            if Product.objects.exclude(pk=product.id).filter(name__iexact=clean_name).exists():
                raise DomainError(f"Another product named '{clean_name}' already exists.")
            product.name = clean_name
        if "category" in data and data["category"] in dict(ProductCategory.choices):
            product.category = data["category"]
        if "unit" in data:
            product.unit = (data["unit"] or "piece").strip()[:24]
        if "description" in data:
            product.description = data["description"].strip()
        if "tagline" in data:
            product.tagline = data["tagline"].strip()
        if "imageUrl" in data:
            product.image_url = (data["imageUrl"] or "").strip()
        if "prepMinutes" in data:
            product.prep_minutes = max(1, int(data["prepMinutes"]))
        if "isActive" in data:
            product.is_active = bool(data["isActive"])
        if "isPublished" in data:
            product.is_published = bool(data["isPublished"])
        if "isAvailable" in data:
            product.is_available = bool(data["isAvailable"])

        if "priceCents" in data:
            new_price = int(data["priceCents"])
            if new_price <= 0:
                raise DomainError("Price must be greater than zero.")
            if new_price != product.price_cents:
                ProductPriceHistory.objects.create(
                    product=product,
                    old_price_cents=product.price_cents,
                    new_price_cents=new_price,
                    changed_by=actor if getattr(actor, "is_authenticated", False) else None,
                    changed_by_label=actor_label(actor),
                    reason=(data.get("priceChangeReason") or "Catalogue price update").strip()[:240],
                )
                product.price_cents = new_price

        product.save()
        if hasattr(product, "finished_item") and product.finished_item:
            inv = product.finished_item
            inv.name = product.name
            inv.is_active = product.is_active
            inv.save(update_fields=["name", "is_active", "updated_at"])
        log_activity(f"{product.name} updated by {actor_label(actor)}.", actor=actor)
    return product
