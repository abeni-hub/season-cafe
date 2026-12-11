import uuid

from django.db import migrations


DEFAULT_CATEGORIES = (
    ("ingredients", "Ingredients", "ግብዓቶች"),
    ("packaging", "Packaging", "ማሸጊያ"),
    ("utilities", "Utilities", "መብራትና ውሃ"),
    ("salaries", "Salaries", "ደመወዝ"),
    ("rent", "Rent", "ኪራይ"),
    ("equipment", "Equipment", "መሳሪያዎች"),
    ("transport", "Transport", "ትራንስፖርት"),
    ("other", "Other", "ሌሎች"),
)


def seed_expense_categories(apps, schema_editor):
    ExpenseCategory = apps.get_model("finance", "ExpenseCategory")
    for slug, name, name_am in DEFAULT_CATEGORIES:
        ExpenseCategory.objects.get_or_create(
            slug=slug,
            defaults={
                "id": uuid.uuid4(),
                "name": name,
                "name_am": name_am,
                "is_system": True,
                "is_active": True,
            },
        )


def reverse_seed(apps, schema_editor):
    ExpenseCategory = apps.get_model("finance", "ExpenseCategory")
    ExpenseCategory.objects.filter(
        slug__in=[item[0] for item in DEFAULT_CATEGORIES],
        is_system=True,
    ).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("finance", "0004_expensecategory_expense"),
    ]

    operations = [
        migrations.RunPython(seed_expense_categories, reverse_seed),
    ]
