from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.accounts.models import AttendanceStatus, StaffProfile, User, Weekday
from apps.accounts.rbac import UserRole, validate_permission_list
from apps.branches.models import Branch
from apps.core.models import AuditLog


class BranchSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = ("id", "code", "name", "name_am", "branch_type", "is_active")
        read_only_fields = fields


class UserSerializer(serializers.ModelSerializer):
    role_display = serializers.CharField(source="get_role_display", read_only=True)
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True, allow_null=True)
    authorized_branches = BranchSummarySerializer(many=True, read_only=True)
    has_global_branch_access = serializers.BooleanField(read_only=True)
    effective_permissions = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "full_name",
            "role",
            "role_display",
            "branch",
            "branch_id",
            "authorized_branches",
            "all_branches_access",
            "has_global_branch_access",
            "preferred_language",
            "granted_permissions",
            "revoked_permissions",
            "effective_permissions",
            "is_active",
            "last_login",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_effective_permissions(self, obj: User) -> list[str]:
        return obj.get_effective_permissions()


class _PermissionValidationMixin:
    def validate_granted_permissions(self, value: list[str]) -> list[str]:
        try:
            return validate_permission_list(value, field_name="granted_permissions")
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def validate_revoked_permissions(self, value: list[str]) -> list[str]:
        try:
            return validate_permission_list(value, field_name="revoked_permissions")
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class UserCreateSerializer(_PermissionValidationMixin, serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8, style={"input_type": "password"})
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    authorized_branch_ids = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="authorized_branches",
        many=True,
        required=False,
    )
    all_branches_access = serializers.BooleanField(required=False, allow_null=True, default=None)

    class Meta:
        model = User
        fields = (
            "email",
            "full_name",
            "password",
            "role",
            "branch_id",
            "authorized_branch_ids",
            "all_branches_access",
            "preferred_language",
            "granted_permissions",
            "revoked_permissions",
            "is_active",
        )

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(email=normalized).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return normalized


class UserUpdateSerializer(_PermissionValidationMixin, serializers.ModelSerializer):
    password = serializers.CharField(
        write_only=True,
        min_length=8,
        required=False,
        allow_blank=False,
        style={"input_type": "password"},
    )
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    authorized_branch_ids = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="authorized_branches",
        many=True,
        required=False,
    )

    class Meta:
        model = User
        fields = (
            "email",
            "full_name",
            "password",
            "role",
            "branch_id",
            "authorized_branch_ids",
            "all_branches_access",
            "preferred_language",
            "granted_permissions",
            "revoked_permissions",
            "is_active",
        )

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        qs = User.objects.filter(email=normalized)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return normalized


class SelfProfileUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("full_name", "preferred_language")


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class LoginResponseSerializer(serializers.Serializer):
    access = serializers.CharField()
    refresh = serializers.CharField()
    user = UserSerializer()


class TokenRefreshSerializer(serializers.Serializer):
    refresh = serializers.CharField()


class LogoutSerializer(serializers.Serializer):
    refresh = serializers.CharField(required=False, allow_blank=False)
    all_sessions = serializers.BooleanField(required=False, default=False)


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, min_length=8, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, min_length=8, trim_whitespace=False)

    def validate(self, attrs: dict) -> dict:
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        return attrs


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    token = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, min_length=8, trim_whitespace=False)

    def validate(self, attrs: dict) -> dict:
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        return attrs


class PermissionCatalogSerializer(serializers.Serializer):
    permissions = serializers.ListField(child=serializers.CharField())
    roles = serializers.ListField(child=serializers.DictField())
    role_defaults = serializers.DictField(child=serializers.ListField(child=serializers.CharField()))


class AuditLogSerializer(serializers.ModelSerializer):
    actor_id = serializers.UUIDField(read_only=True, allow_null=True)
    branch_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = AuditLog
        fields = (
            "id",
            "actor_id",
            "actor_email",
            "actor_name",
            "action",
            "target_type",
            "target_id",
            "branch_id",
            "ip_address",
            "metadata",
            "created_at",
        )
        read_only_fields = fields


class UserBranchAssignmentSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    authorized_branch_ids = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="authorized_branches",
        many=True,
        required=False,
    )
    role = serializers.ChoiceField(choices=UserRole.choices, required=False)
    all_branches_access = serializers.BooleanField(required=False)


class StaffProfileSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    user_id = serializers.UUIDField(read_only=True, allow_null=True)
    role_display = serializers.CharField(source="get_role_display", read_only=True)
    work_start_time = serializers.TimeField(format="%H:%M", read_only=True)
    work_end_time = serializers.TimeField(format="%H:%M", read_only=True)
    break_start_time = serializers.TimeField(format="%H:%M", read_only=True, allow_null=True)
    break_end_time = serializers.TimeField(format="%H:%M", read_only=True, allow_null=True)

    class Meta:
        model = StaffProfile
        fields = (
            "id",
            "user_id",
            "branch",
            "branch_id",
            "full_name",
            "role",
            "role_display",
            "role_title",
            "phone",
            "rest_day",
            "work_start_time",
            "work_end_time",
            "break_start_time",
            "break_end_time",
            "today_status",
            "last_updated_date",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class StaffProfileWriteSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
    )
    user_id = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        source="user",
        required=False,
        allow_null=True,
    )
    work_start_time = serializers.TimeField(
        format="%H:%M",
        input_formats=["%H:%M", "%H:%M:%S"],
        required=False,
    )
    work_end_time = serializers.TimeField(
        format="%H:%M",
        input_formats=["%H:%M", "%H:%M:%S"],
        required=False,
    )
    break_start_time = serializers.TimeField(
        format="%H:%M",
        input_formats=["%H:%M", "%H:%M:%S"],
        required=False,
        allow_null=True,
    )
    break_end_time = serializers.TimeField(
        format="%H:%M",
        input_formats=["%H:%M", "%H:%M:%S"],
        required=False,
        allow_null=True,
    )

    class Meta:
        model = StaffProfile
        fields = (
            "user_id",
            "branch_id",
            "full_name",
            "role",
            "role_title",
            "phone",
            "rest_day",
            "work_start_time",
            "work_end_time",
            "break_start_time",
            "break_end_time",
            "today_status",
            "is_active",
        )

    def validate_user_id(self, value: User | None) -> User | None:
        if value is not None:
            qs = StaffProfile.objects.filter(user=value)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError("This user already has a staff profile.")
        return value

    def validate(self, attrs):
        work_start = attrs.get(
            "work_start_time",
            getattr(self.instance, "work_start_time", None),
        )
        work_end = attrs.get(
            "work_end_time",
            getattr(self.instance, "work_end_time", None),
        )
        break_start = attrs.get(
            "break_start_time",
            getattr(self.instance, "break_start_time", None),
        )
        break_end = attrs.get(
            "break_end_time",
            getattr(self.instance, "break_end_time", None),
        )

        if work_start is not None and work_end is not None and work_start >= work_end:
            raise serializers.ValidationError(
                {"work_end_time": "Work end time must be after work start time."}
            )
        if (break_start is None) != (break_end is None):
            raise serializers.ValidationError(
                {"break_end_time": "Provide both break start and break end times."}
            )
        if break_start is not None and break_end is not None:
            if break_start >= break_end:
                raise serializers.ValidationError(
                    {"break_end_time": "Break end time must be after break start time."}
                )
            if work_start is not None and break_start < work_start:
                raise serializers.ValidationError(
                    {"break_start_time": "Break cannot start before working hours."}
                )
            if work_end is not None and break_end > work_end:
                raise serializers.ValidationError(
                    {"break_end_time": "Break cannot end after working hours."}
                )
        return attrs


class StaffAttendanceSerializer(serializers.Serializer):
    today_status = serializers.ChoiceField(choices=AttendanceStatus.choices)
    rest_day = serializers.ChoiceField(choices=Weekday.choices, required=False)
