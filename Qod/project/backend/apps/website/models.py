from django.core.validators import MinLengthValidator
from django.db import models

from apps.core.models import TimestampedModel, UUIDModel


class WebsiteSettings(UUIDModel, TimestampedModel):
    """Editable content fields currently exposed by the website settings screen."""

    singleton_key = models.CharField(max_length=16, unique=True, default="default", editable=False)
    hero_title = models.CharField(max_length=200, default="Artisan French-inspired patisserie baked fresh each morning.")
    hero_subtitle = models.TextField(blank=True, default="")
    cafe_hours = models.CharField(max_length=160, blank=True, default="")
    home_bakery_note = models.CharField(max_length=255, blank=True, default="")
    featured_product_ids = models.JSONField(default=list, blank=True)
    banner_text = models.CharField(max_length=255, blank=True, default="")
    logo = models.ImageField(upload_to="website/", null=True, blank=True)

    class Meta:
        verbose_name_plural = "website settings"

    def __str__(self) -> str:
        return "Website content"


class WebsiteInquiry(UUIDModel):
    """Public contact or custom-order request, visible only to authorized staff."""

    class InquiryType(models.TextChoices):
        CUSTOM_CAKE = "custom_cake", "Custom cake"
        CORPORATE = "corporate", "Corporate"
        GOVERNMENT = "government", "Government"
        BULK = "bulk", "Bulk"
        GENERAL = "general", "General"

    name = models.CharField(max_length=150)
    email = models.EmailField(max_length=254)
    phone = models.CharField(max_length=40, blank=True)
    type = models.CharField(max_length=24, choices=InquiryType.choices, default=InquiryType.GENERAL)
    message = models.TextField(validators=[MinLengthValidator(10)])
    handled = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.get_type_display()} inquiry from {self.name}"
