from django.db import models

from apps.core.models import TimestampedModel, UUIDModel


class BranchType(models.TextChoices):
    KITCHEN_HUB = "kitchen_hub", "Kitchen Hub"
    CAFE_BRANCH = "cafe_branch", "Café Branch"
    COMBINED = "combined", "Combined"


class Branch(UUIDModel, TimestampedModel):
    """Physical bakery, central kitchen, or retail café location."""

    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=120)
    name_am = models.CharField(max_length=120, blank=True)
    branch_type = models.CharField(
        max_length=20,
        choices=BranchType.choices,
        default=BranchType.CAFE_BRANCH,
    )
    address = models.CharField(max_length=255, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    manager_name = models.CharField(max_length=120, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("code",)
        verbose_name_plural = "branches"

    def __str__(self) -> str:
        return f"{self.code} — {self.name}"
