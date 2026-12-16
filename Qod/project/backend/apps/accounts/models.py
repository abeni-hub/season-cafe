from datetime import time
from typing import Any, ClassVar

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.utils import timezone

from apps.accounts.rbac import (
    UserRole,
    compute_effective_permissions,
    user_has_permission,
    validate_permission_list,
)
from apps.core.models import TimestampedModel, UUIDModel


class UserManager(BaseUserManager["User"]):
    """Custom manager using email as the unique login identifier."""

    use_in_migrations = True

    def _create_user(
        self,
        email: str,
        password: str | None,
        **extra_fields: Any,
    ) -> "User":
        if not email or not email.strip():
            raise ValueError("An email address is required.")
        normalized_email = self.normalize_email(email.strip()).lower()
        user = self.model(email=normalized_email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.full_clean(exclude=["password"])
        user.save(using=self._db)
        return user

    def create_user(
        self,
        email: str,
        password: str | None = None,
        **extra_fields: Any,
    ) -> "User":
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        extra_fields.setdefault("is_active", True)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(
        self,
        email: str,
        password: str | None = None,
        **extra_fields: Any,
    ) -> "User":
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_active", True)
        extra_fields.setdefault("role", UserRole.OWNER)
        extra_fields.setdefault("all_branches_access", True)
        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        return self._create_user(email, password, **extra_fields)


class User(UUIDModel, TimestampedModel, AbstractBaseUser, PermissionsMixin):
    """ERP user with role-based permissions and branch-access scoping."""

    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150)
    role = models.CharField(
        max_length=32,
        choices=UserRole.choices,
        default=UserRole.CASHIER,
        db_index=True,
    )
    branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="staff_users",
    )
    authorized_branches = models.ManyToManyField(
        "branches.Branch",
        blank=True,
        related_name="authorized_users",
    )
    all_branches_access = models.BooleanField(default=False)
    preferred_language = models.CharField(
        max_length=5,
        choices=[("en", "English"), ("am", "Amharic")],
        default="en",
    )
    granted_permissions = models.JSONField(default=list, blank=True)
    revoked_permissions = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    is_staff = models.BooleanField(default=False)
    token_version = models.PositiveIntegerField(default=1)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: ClassVar[list[str]] = ["full_name"]

    class Meta:
        ordering = ("full_name", "email")

    def __str__(self) -> str:
        return f"{self.full_name} <{self.email}>"

    def clean(self) -> None:
        super().clean()
        self.email = (self.email or "").strip().lower()
        self.full_name = (self.full_name or "").strip()
        self.granted_permissions = validate_permission_list(
            self.granted_permissions or [],
            field_name="granted_permissions",
        )
        self.revoked_permissions = validate_permission_list(
            self.revoked_permissions or [],
            field_name="revoked_permissions",
        )

    @property
    def is_owner_or_superadmin(self) -> bool:
        return bool(self.is_superuser or self.role == UserRole.OWNER)

    @property
    def has_global_branch_access(self) -> bool:
        return bool(self.is_active and (self.is_superuser or (self.role == UserRole.OWNER and self.all_branches_access)))

    def get_authorized_branch_ids(self) -> set:
        """Return active branch UUIDs this user is permitted to access."""
        from apps.branches.models import Branch

        if not self.is_active:
            return set()
        if self.has_global_branch_access:
            return set(Branch.objects.filter(is_active=True).values_list("id", flat=True))

        branch_ids = set(
            self.authorized_branches.filter(is_active=True).values_list("id", flat=True)
        )
        if self.branch_id and Branch.objects.filter(pk=self.branch_id, is_active=True).exists():
            branch_ids.add(self.branch_id)
        return branch_ids

    def can_access_branch(self, branch_id: Any) -> bool:
        """Check whether this user can access a specific branch ID."""
        if not self.is_active or not branch_id:
            return False
        if self.has_global_branch_access:
            from apps.branches.models import Branch

            return Branch.objects.filter(pk=branch_id, is_active=True).exists()
        return str(branch_id) in {str(bid) for bid in self.get_authorized_branch_ids()}

    def get_effective_permissions(self) -> list[str]:
        return compute_effective_permissions(self)

    def has_erp_permission(self, permission: str) -> bool:
        return user_has_permission(self, permission)


class PasswordResetToken(UUIDModel):
    """Single-use, time-bounded SHA-256 hashed password reset token."""

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="password_reset_tokens",
    )
    token_hash = models.CharField(max_length=64, unique=True, db_index=True)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"PasswordResetToken(user={self.user_id}, used={self.used_at is not None})"


class Weekday(models.TextChoices):
    MONDAY = "mon", "Monday"
    TUESDAY = "tue", "Tuesday"
    WEDNESDAY = "wed", "Wednesday"
    THURSDAY = "thu", "Thursday"
    FRIDAY = "fri", "Friday"
    SATURDAY = "sat", "Saturday"
    SUNDAY = "sun", "Sunday"


class AttendanceStatus(models.TextChoices):
    WORKING = "working", "Working"
    REST_DAY = "rest_day", "Rest Day"
    ABSENT = "absent", "Absent"


class StaffProfile(UUIDModel, TimestampedModel):
    """Operational staff profile, branch assignment, and weekly rest schedule."""

    user = models.OneToOneField(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="staff_profile",
    )
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="staff_profiles",
    )
    full_name = models.CharField(max_length=150)
    role = models.CharField(
        max_length=32,
        choices=UserRole.choices,
        default=UserRole.CASHIER,
        db_index=True,
    )
    role_title = models.CharField(max_length=80)
    phone = models.CharField(max_length=40, blank=True)
    rest_day = models.CharField(
        max_length=3,
        choices=Weekday.choices,
        default=Weekday.MONDAY,
    )
    work_start_time = models.TimeField(default=time(8, 0))
    work_end_time = models.TimeField(default=time(17, 0))
    break_start_time = models.TimeField(null=True, blank=True, default=time(12, 30))
    break_end_time = models.TimeField(null=True, blank=True, default=time(13, 30))
    today_status = models.CharField(
        max_length=16,
        choices=AttendanceStatus.choices,
        default=AttendanceStatus.WORKING,
    )
    last_updated_date = models.DateField(default=timezone.localdate)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("full_name",)

    def __str__(self) -> str:
        return f"{self.full_name} ({self.role_title} · {self.branch.code})"
