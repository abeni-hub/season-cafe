import os
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.utils import timezone

from apps.accounts.models import StaffProfile, User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchType
from apps.branches.services import create_branch_with_settings, get_or_create_branch_settings
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.catalog.services import create_category, create_product, create_unit_of_measure
from apps.core.models import (
    Notification,
    NotificationCategory,
    NotificationUrgency,
)
from apps.core.services import create_notification, get_or_create_business_settings
from apps.finance.models import Expense, ExpenseCategory, PaymentMethod
from apps.finance.services import ensure_default_expense_categories, record_expense
from apps.inventory.models import (
    FinishedProductMovement,
    MovementReason,
    RawMaterial,
    RawMaterialType,
)
from apps.inventory.services import adjust_finished_product_stock
from apps.orders.models import (
    Customer,
    CustomerOrder,
    CustomerType,
    OrderChannel,
    OrderKind,
    OrderStatus,
    Sale,
)
from apps.orders.order_services import create_customer_order
from apps.orders.services import complete_sale, create_customer
from apps.production.models import ProductionBatch, ProductionStatus, Recipe
from apps.production.services import (
    complete_production_batch,
    create_production_batch,
    create_recipe,
    start_production_batch,
)
from apps.purchasing.models import PurchaseOrder, PurchaseOrderStatus, Supplier, SupplierPayment
from apps.purchasing.services import (
    create_purchase_order,
    create_supplier,
    receive_purchase_order,
    record_supplier_payment,
)
from apps.website.models import WebsiteInquiry, WebsiteSettings

SEED_PREFIX = "season-cake-demo-v1"
OWNER_EMAIL = "demo-owner@seasoncake.example"


class Command(BaseCommand):
    help = "Create idempotent Season Cake sample records in a development or test database."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Show existing record counts without creating or changing data.",
        )
        parser.add_argument(
            "--allow-postgres",
            action="store_true",
            help="Explicitly allow seeding the configured PostgreSQL development database.",
        )

    def handle(self, *args, **options):
        self._assert_safe_target(allow_postgres=options["allow_postgres"])
        self.stdout.write(
            f"Target: {settings.SETTINGS_MODULE} / {connection.vendor} / "
            f"{connection.settings_dict['NAME']}"
        )
        self._write_counts()
        if options["dry_run"]:
            return

        owner_password = os.environ.get("SEASON_CAKE_DEMO_OWNER_PASSWORD", "")
        staff_password = os.environ.get("SEASON_CAKE_DEMO_STAFF_PASSWORD", "")
        if not User.objects.filter(email=OWNER_EMAIL).exists() and not owner_password:
            raise CommandError(
                "Set SEASON_CAKE_DEMO_OWNER_PASSWORD to a strong development-only password "
                "before creating the demo owner."
            )

        with transaction.atomic():
            owner, branches, staff, supplier, materials, products = self._seed_foundation(
                owner_password, staff_password
            )
            self._seed_purchasing(owner, branches["HQ"], supplier, materials)
            self._seed_recipes(owner, products, materials)
            self._seed_production(owner, branches["HQ"], staff["production"], products)
            customer = self._seed_customer(owner, branches["BOLE"])
            self._seed_branch_shelf_stock(owner, branches["BOLE"], products)
            self._seed_sale(owner, branches["BOLE"], customer, products)
            self._seed_customer_order(owner, branches, customer, products, staff["production"])
            self._seed_expense(owner, branches["BOLE"])
            self._seed_website(products)
            self._seed_notification(owner, branches["BOLE"])

        self.stdout.write(self.style.SUCCESS("Season Cake demo records are ready."))
        self._write_counts()

    @staticmethod
    def _assert_safe_target(*, allow_postgres: bool) -> None:
        settings_module = settings.SETTINGS_MODULE
        is_test = settings_module.endswith(".test")
        is_development = settings_module.endswith(".dev") and settings.DEBUG
        if not (is_test or is_development):
            raise CommandError("Seeding is allowed only with config.settings.dev or config.settings.test.")

        if connection.vendor == "sqlite":
            return
        if connection.vendor != "postgresql":
            raise CommandError(f"Seeding is not supported for database backend {connection.vendor!r}.")

        db_name = str(connection.settings_dict["NAME"]).lower()
        if "prod" in db_name or "production" in db_name:
            raise CommandError("Refusing to seed a database whose name indicates production.")
        if not is_development or not allow_postgres:
            raise CommandError(
                "PostgreSQL seeding requires config.settings.dev and the explicit --allow-postgres flag."
            )

    def _write_counts(self):
        counts = (
            ("users", User),
            ("branches", Branch),
            ("products", Product),
            ("raw materials", RawMaterial),
            ("purchase orders", PurchaseOrder),
            ("production batches", ProductionBatch),
            ("customer orders", CustomerOrder),
            ("sales", Sale),
            ("expenses", Expense),
        )
        self.stdout.write("Existing records: " + ", ".join(
            f"{label}={model.objects.count()}" for label, model in counts
        ))

    def _seed_foundation(self, owner_password, staff_password):
        owner = User.objects.filter(email=OWNER_EMAIL).first()
        if owner is None:
            owner = User.objects.create_superuser(
                email=OWNER_EMAIL,
                password=owner_password,
                full_name="Season Cake Development Owner",
                role=UserRole.OWNER,
                all_branches_access=True,
            )
        elif owner_password and not owner.check_password(owner_password):
            owner.set_password(owner_password)
            owner.token_version += 1
            owner.save(update_fields=["password", "token_version", "updated_at"])

        branch_specs = (
            ("DEMO-HQ", "Season Cake Home Bakery & Kitchen", BranchType.KITCHEN_HUB),
            ("DEMO-BOLE", "Season Cake Bole Café", BranchType.CAFE_BRANCH),
        )
        branches = {}
        for code, name, branch_type in branch_specs:
            branch = Branch.objects.filter(code=code).first()
            if branch is None:
                branch = create_branch_with_settings(
                    actor=owner,
                    validated_data={
                        "code": code,
                        "name": name,
                        "branch_type": branch_type,
                        "address": "Addis Ababa, Ethiopia",
                        "is_active": True,
                    },
                )
            get_or_create_branch_settings(branch)
            branches["HQ" if branch_type == BranchType.KITCHEN_HUB else "BOLE"] = branch

        staff_specs = (
            ("demo-manager@seasoncake.example", "Demo Branch Manager", UserRole.MANAGER, "BOLE", "Branch Manager"),
            ("demo-cashier@seasoncake.example", "Demo Café Cashier", UserRole.CASHIER, "BOLE", "Cashier"),
            ("demo-baker@seasoncake.example", "Demo Head Baker", UserRole.PRODUCTION_STAFF, "HQ", "Head Baker"),
            ("demo-inventory@seasoncake.example", "Demo Storekeeper", UserRole.INVENTORY_STAFF, "HQ", "Storekeeper"),
        )
        staff = {}
        for email, full_name, role, branch_key, title in staff_specs:
            user, created = User.objects.get_or_create(
                email=email,
                defaults={
                    "full_name": full_name,
                    "role": role,
                    "branch": branches[branch_key],
                    "is_active": True,
                },
            )
            if staff_password and not user.check_password(staff_password):
                user.set_password(staff_password)
                if not created:
                    user.token_version += 1
                    user.save(update_fields=["password", "token_version", "updated_at"])
                else:
                    user.save(update_fields=["password"])
            elif created:
                user.set_unusable_password()
                user.save(update_fields=["password"])
            StaffProfile.objects.get_or_create(
                user=user,
                defaults={
                    "branch": branches[branch_key],
                    "full_name": full_name,
                    "role": role,
                    "role_title": title,
                    "is_active": True,
                },
            )
            staff_key = "production" if role == UserRole.PRODUCTION_STAFF else role
            staff[staff_key] = user

        get_or_create_business_settings()
        unit_specs = (
            ("demo-kg", "Kilogram", True),
            ("demo-l", "Litre", True),
            ("demo-pcs", "Pieces", False),
        )
        units = {}
        for code, name, fractional in unit_specs:
            unit = UnitOfMeasure.objects.filter(code=code).first()
            if unit is None:
                unit = create_unit_of_measure(
                    actor=owner,
                    validated_data={"code": code, "name": name, "is_fractional": fractional},
                )
            units[code] = unit

        category_specs = (
            ("demo-cakes", "Celebration Cakes"),
            ("demo-pastries", "Pastries & Cookies"),
        )
        categories = {}
        for slug, name in category_specs:
            category = ProductCategory.objects.filter(slug=slug).first()
            if category is None:
                category = create_category(
                    actor=owner,
                    validated_data={"slug": slug, "name": name, "is_active": True},
                )
            categories[slug] = category

        supplier = Supplier.objects.filter(name="Season Cake Demo Ingredients").first()
        if supplier is None:
            supplier = create_supplier(
                actor=owner,
                validated_data={
                    "name": "Season Cake Demo Ingredients",
                    "contact_person": "Abebe Supplier",
                    "phone": "+251911000001",
                    "email": "ingredients@seasoncake.example",
                    "items_supplied": "Flour, dairy, chocolate, baking ingredients and packaging",
                    "is_active": True,
                },
            )

        material_specs = (
            ("DEMO-FLOUR", "Cake flour", "demo-kg", RawMaterialType.INGREDIENT, "65.000", "95.00", "20.000"),
            ("DEMO-SUGAR", "Fine sugar", "demo-kg", RawMaterialType.INGREDIENT, "35.000", "110.00", "10.000"),
            ("DEMO-EGGS", "Fresh eggs", "demo-pcs", RawMaterialType.INGREDIENT, "600.000", "12.00", "120.000"),
            ("DEMO-BUTTER", "Unsalted butter", "demo-kg", RawMaterialType.INGREDIENT, "30.000", "720.00", "8.000"),
            ("DEMO-MILK", "Fresh milk", "demo-l", RawMaterialType.INGREDIENT, "45.000", "90.00", "12.000"),
            ("DEMO-CHOC", "Dark chocolate", "demo-kg", RawMaterialType.INGREDIENT, "18.000", "980.00", "4.000"),
            ("DEMO-VANILLA", "Vanilla extract", "demo-kg", RawMaterialType.INGREDIENT, "3.000", "2400.00", "0.500"),
            ("DEMO-BOX", "Cake boxes", "demo-pcs", RawMaterialType.PACKAGING, "240.000", "28.00", "40.000"),
        )
        materials = {}
        for sku, name, unit_code, material_type, stock_qty, cost, reorder in material_specs:
            material = RawMaterial.objects.filter(sku=sku).first()
            if material is None:
                from apps.inventory.services import create_raw_material

                material = create_raw_material(
                    actor=owner,
                    validated_data={
                        "sku": sku,
                        "name": name,
                        "material_type": material_type,
                        "unit": units[unit_code],
                        "default_supplier": supplier,
                        "unit_cost_etb": Decimal(cost),
                        "reorder_level": Decimal(reorder),
                        "is_active": True,
                    },
                )
            materials[sku] = (material, Decimal(stock_qty))

        product_specs = (
            ("demo-chocolate-cake", "Chocolate Cake", "Rich cocoa sponge with dark chocolate ganache.", "demo-cakes", "750.00", "390.00", "20"),
            ("demo-vanilla-cake", "Vanilla Cake", "Vanilla sponge finished with buttercream.", "demo-cakes", "680.00", "340.00", "20"),
            ("demo-black-forest", "Black Forest Cake", "Chocolate, cream and cherry celebration cake.", "demo-cakes", "1150.00", "590.00", "20"),
            ("demo-birthday-cake", "Birthday Cake", "Custom-decorated vanilla celebration cake.", "demo-cakes", "1450.00", "720.00", "20"),
            ("demo-cupcakes", "Cupcakes", "Box of six freshly baked cupcakes.", "demo-pastries", "420.00", "185.00", "12"),
            ("demo-cookies", "Butter Cookies", "Small-batch butter cookies.", "demo-pastries", "260.00", "105.00", "12"),
            ("demo-cheesecake", "Cheesecake", "Baked cream-cheese cake with seasonal fruit.", "demo-cakes", "980.00", "510.00", "20"),
        )
        products = {}
        for code, name, description, category_slug, price, cost, prep_minutes in product_specs:
            product = Product.objects.filter(code=code).first()
            if product is None:
                product = create_product(
                    actor=owner,
                    validated_data={
                        "code": code,
                        "category": categories[category_slug],
                        "unit": units["demo-pcs"],
                        "name": name,
                        "description": description,
                        "base_price_etb": Decimal(price),
                        "cost_per_unit_etb": Decimal(cost),
                        "prep_minutes": int(prep_minutes),
                        "available": True,
                        "visible_on_website": True,
                        "is_active": True,
                        "variants": [{
                            "sku": f"{code}-std",
                            "name": "Standard",
                            "price_etb": Decimal(price),
                            "cost_per_unit_etb": Decimal(cost),
                            "is_default": True,
                            "is_active": True,
                        }],
                    },
                )
            variant = product.variants.filter(is_active=True, is_default=True).first()
            if variant is None:
                variant = product.variants.filter(is_active=True).first()
            if variant is None:
                variant = ProductVariant.objects.filter(product=product).first()
            if variant is None:
                raise CommandError(f"Seed product {code} has no variant; refusing to seed dependent data.")
            products[code] = (product, variant)

        return owner, branches, staff, supplier, materials, products

    def _seed_purchasing(self, owner, branch, supplier, materials):
        key = f"{SEED_PREFIX}-po"
        purchase_order = PurchaseOrder.objects.filter(branch=branch, idempotency_key=key).first()
        if purchase_order is None:
            purchase_order = create_purchase_order(
                actor=owner,
                branch=branch,
                supplier=supplier,
                idempotency_key=key,
                notes="Development opening purchase for bakery operations.",
                lines=[
                    {
                        "material": material,
                        "quantity": quantity,
                        "unit_cost_etb": material.unit_cost_etb,
                    }
                    for material, quantity in materials.values()
                ],
            )
        if purchase_order.status in {PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.SENT}:
            purchase_order = receive_purchase_order(actor=owner, purchase_order=purchase_order)

        payment_key = f"{SEED_PREFIX}-supplier-payment"
        if (
            purchase_order.balance_due_etb > Decimal("0.00")
            and not SupplierPayment.objects.filter(branch=branch, idempotency_key=payment_key).exists()
        ):
            payment_amount = min(purchase_order.balance_due_etb, Decimal("20000.00"))
            record_supplier_payment(
                actor=owner,
                branch=branch,
                supplier=supplier,
                purchase_order=purchase_order,
                amount_etb=payment_amount,
                payment_method=PaymentMethod.CASH,
                idempotency_key=payment_key,
                notes="Development sample supplier settlement.",
            )

    def _seed_recipes(self, owner, products, materials):
        flour = materials["DEMO-FLOUR"][0]
        sugar = materials["DEMO-SUGAR"][0]
        eggs = materials["DEMO-EGGS"][0]
        butter = materials["DEMO-BUTTER"][0]
        milk = materials["DEMO-MILK"][0]
        chocolate = materials["DEMO-CHOC"][0]
        vanilla = materials["DEMO-VANILLA"][0]
        boxes = materials["DEMO-BOX"][0]
        recipe_specs = (
            ("demo-vanilla-cake", [(flour, "2.400"), (sugar, "1.200"), (eggs, "24.000"), (butter, "1.000"), (milk, "2.000"), (vanilla, "0.050"), (boxes, "20.000")]),
            ("demo-chocolate-cake", [(flour, "2.400"), (sugar, "1.200"), (eggs, "24.000"), (butter, "1.000"), (milk, "2.000"), (chocolate, "0.900"), (vanilla, "0.030"), (boxes, "20.000")]),
            ("demo-black-forest", [(flour, "2.400"), (sugar, "1.200"), (eggs, "24.000"), (butter, "1.000"), (milk, "2.000"), (chocolate, "1.200"), (boxes, "20.000")]),
        )
        for code, lines in recipe_specs:
            product, variant = products[code]
            if Recipe.objects.filter(variant=variant).exists():
                continue
            create_recipe(
                actor=owner,
                validated_data={
                    "variant": variant,
                    "yield_units": Decimal("20.000"),
                    "packaging_cost_per_unit_etb": Decimal("28.00"),
                    "labour_cost_per_unit_etb": Decimal("45.00"),
                    "notes": f"Season Cake demo bill of materials for {product.name}.",
                    "lines": [
                        {"material": material, "quantity": Decimal(quantity)}
                        for material, quantity in lines
                    ],
                },
            )

    def _seed_production(self, owner, branch, production_user, products):
        product, variant = products["demo-vanilla-cake"]
        key = f"{SEED_PREFIX}-production"
        batch = ProductionBatch.objects.filter(branch=branch, idempotency_key=key).first()
        if batch is None:
            batch = create_production_batch(
                actor=owner,
                branch=branch,
                variant=variant,
                planned_quantity=Decimal("20.000"),
                consume_recipe=True,
                idempotency_key=key,
                assigned_staff=StaffProfile.objects.filter(user=production_user).first(),
                notes=f"Development sample batch for {product.name}.",
            )
        if batch.status == ProductionStatus.PLANNED:
            batch = start_production_batch(actor=owner, batch=batch)
        if batch.status in {ProductionStatus.IN_PRODUCTION, ProductionStatus.QUALITY_CHECK}:
            complete_production_batch(
                actor=owner,
                batch=batch,
                good_quantity=Decimal("18.000"),
                wastage_quantity=Decimal("2.000"),
            )

    def _seed_customer(self, owner, branch):
        email = "demo.customer@seasoncake.example"
        customer = Customer.objects.filter(email=email).first()
        if customer is None:
            customer = create_customer(
                actor=owner,
                validated_data={
                    "branch": branch,
                    "customer_type": CustomerType.INDIVIDUAL,
                    "name": "Hana Bekele",
                    "email": email,
                    "phone": "+251911000002",
                    "address": "Bole, Addis Ababa",
                    "notes": "Development sample customer.",
                    "is_active": True,
                },
            )
        return customer

    def _seed_branch_shelf_stock(self, owner, branch, products):
        for code, quantity in (("demo-vanilla-cake", "12.000"), ("demo-cupcakes", "24.000")):
            _, variant = products[code]
            key = f"{SEED_PREFIX}-opening-stock-{code}"
            if not FinishedProductMovement.objects.filter(idempotency_key=key).exists():
                adjust_finished_product_stock(
                    actor=owner,
                    branch=branch,
                    variant=variant,
                    quantity_delta=Decimal(quantity),
                    reason=MovementReason.OPENING_BALANCE,
                    reference=f"OPEN-{code.upper()}",
                    note="Development opening shelf stock.",
                    idempotency_key=key,
                )

    def _seed_sale(self, owner, branch, customer, products):
        key = f"{SEED_PREFIX}-sale"
        if Sale.objects.filter(branch=branch, idempotency_key=key).exists():
            return
        _, variant = products["demo-vanilla-cake"]
        complete_sale(
            actor=owner,
            branch=branch,
            customer=customer,
            customer_name=customer.name,
            payment_method=PaymentMethod.CASH,
            items=[{"variant": variant, "quantity": Decimal("2.000")}],
            idempotency_key=key,
            notes="Development sample counter sale.",
        )

    def _seed_customer_order(self, owner, branches, customer, products, production_user):
        branch = branches["BOLE"]
        key = f"{SEED_PREFIX}-customer-order"
        if CustomerOrder.objects.filter(branch=branch, idempotency_key=key).exists():
            return
        product, variant = products["demo-birthday-cake"]
        create_customer_order(
            actor=owner,
            branch=branch,
            idempotency_key=key,
            validated_data={
                "customer": customer,
                "customer_name": customer.name,
                "customer_phone": customer.phone,
                "kind": OrderKind.CUSTOM,
                "source_channel": OrderChannel.PHONE,
                "fulfillment_channel": "direct_kitchen",
                "status": OrderStatus.CONFIRMED,
                "production_branch": branches["HQ"],
                "assigned_staff": StaffProfile.objects.filter(user=production_user).first(),
                "delivery_date": timezone.localdate() + timedelta(days=3),
                "delivery_address": customer.address,
                "notes": "Vanilla birthday cake with seasonal fruit decoration.",
                "deposit_etb": Decimal("3000.00"),
                "payment_method": PaymentMethod.CASH,
                "lines": [{
                    "product": product,
                    "variant": variant,
                    "description": "Birthday cake with seasonal fruit decoration",
                    "quantity": Decimal("1.000"),
                    "shop_quantity": Decimal("0.000"),
                    "kitchen_quantity": Decimal("1.000"),
                    "unit_price_etb": Decimal("6500.00"),
                }],
            },
        )

    def _seed_expense(self, owner, branch):
        key = f"{SEED_PREFIX}-expense"
        if Expense.objects.filter(branch=branch, idempotency_key=key).exists():
            return
        ensure_default_expense_categories()
        category = ExpenseCategory.objects.get(slug="utilities")
        record_expense(
            actor=owner,
            branch=branch,
            category=category,
            description="Development sample café utilities",
            amount_etb=Decimal("3250.00"),
            payment_method=PaymentMethod.CASH,
            paid_to="Addis Power & Water",
            idempotency_key=key,
            notes="Development sample expense.",
        )

    @staticmethod
    def _seed_website(products):
        featured = [str(products[code][0].id) for code in (
            "demo-chocolate-cake",
            "demo-vanilla-cake",
            "demo-black-forest",
        )]
        WebsiteSettings.objects.get_or_create(
            singleton_key="default",
            defaults={
                "hero_title": "Freshly baked for every celebration",
                "hero_subtitle": "Season Cake brings handmade cakes and pastries to Addis Ababa.",
                "cafe_hours": "Daily, 7:30 AM–8:30 PM",
                "home_bakery_note": "Baked fresh each morning in our Addis Ababa kitchen.",
                "featured_product_ids": featured,
                "banner_text": "Made fresh with care.",
            },
        )
        inquiry_email = "demo.inquiry@seasoncake.example"
        inquiry_message = "Please share options and pricing for a family celebration cake."
        if not WebsiteInquiry.objects.filter(email=inquiry_email, message=inquiry_message).exists():
            WebsiteInquiry.objects.create(
                name="Mekdes Alemu",
                email=inquiry_email,
                phone="+251911000003",
                type=WebsiteInquiry.InquiryType.CUSTOM_CAKE,
                message=inquiry_message,
            )

    @staticmethod
    def _seed_notification(owner, branch):
        target_id = f"{SEED_PREFIX}-welcome"
        exists = Notification.objects.filter(
            category=NotificationCategory.SYSTEM,
            target_type="seed_demo_data",
            target_id=target_id,
        ).exists()
        if not exists:
            create_notification(
                category=NotificationCategory.SYSTEM,
                urgency=NotificationUrgency.NORMAL,
                title="Demo ERP data is ready",
                message=f"Sample bakery operations are available for {branch.code}.",
                branch=branch,
                target_route="/bms/dashboard",
                target_roles=[UserRole.OWNER, UserRole.MANAGER],
                target_type="seed_demo_data",
                target_id=target_id,
                actor=owner,
                metadata={"seed_version": 1},
            )
