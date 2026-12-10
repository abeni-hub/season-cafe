from typing import ClassVar

from django.db.models import Q
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import generics, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import StaffProfile, User
from apps.accounts.permissions import (
    HasActionPermissions,
    get_authorized_branches_queryset,
    get_scoped_branch_ids,
    require_permissions,
)
from apps.accounts.rbac import ALL_PERMISSIONS, ROLE_DEFAULT_PERMISSIONS, UserRole
from apps.accounts.serializers import (
    AuditLogSerializer,
    BranchSummarySerializer,
    LoginResponseSerializer,
    LoginSerializer,
    LogoutSerializer,
    PasswordChangeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    PermissionCatalogSerializer,
    SelfProfileUpdateSerializer,
    StaffAttendanceSerializer,
    StaffProfileSerializer,
    StaffProfileWriteSerializer,
    TokenRefreshSerializer,
    UserBranchAssignmentSerializer,
    UserCreateSerializer,
    UserSerializer,
    UserUpdateSerializer,
)
from apps.accounts.services import (
    assign_user_branch_and_role,
    authenticate_user,
    change_user_password,
    confirm_password_reset,
    create_erp_user,
    create_staff_profile,
    delete_erp_user,
    delete_staff_profile,
    logout_user,
    refresh_user_token,
    request_password_reset,
    set_user_active_status,
    update_erp_user,
    update_staff_attendance,
    update_staff_profile,
)
from apps.accounts.throttling import LoginRateThrottle, PasswordResetRateThrottle
from apps.core.audit import record_audit_log
from apps.core.models import AuditLog


class LoginView(APIView):
    """Authenticate with email and password to receive JWT access and refresh tokens."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (LoginRateThrottle,)

    def get_authenticate_header(self, request: Request) -> str:
        return 'Bearer realm="api"'

    @extend_schema(
        tags=["Authentication"],
        request=LoginSerializer,
        responses={200: LoginResponseSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user, refresh, access = authenticate_user(
            email=serializer.validated_data["email"],
            password=serializer.validated_data["password"],
            request=request._request,
        )
        return Response(
            {
                "access": access,
                "refresh": refresh,
                "user": UserSerializer(user).data,
            },
            status=status.HTTP_200_OK,
        )


class RefreshTokenView(APIView):
    """Exchange a valid refresh token for a new access (and rotated refresh) token."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    def get_authenticate_header(self, request: Request) -> str:
        return 'Bearer realm="api"'

    @extend_schema(
        tags=["Authentication"],
        request=TokenRefreshSerializer,
        responses={
            200: inline_serializer(
                name="TokenRefreshResponse",
                fields={
                    "access": serializers.CharField(),
                    "refresh": serializers.CharField(required=False),
                },
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = TokenRefreshSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        tokens = refresh_user_token(raw_refresh=serializer.validated_data["refresh"])
        return Response(tokens, status=status.HTTP_200_OK)


class LogoutView(APIView):
    """Blacklist the current refresh token (and optionally revoke all sessions)."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        tags=["Authentication"],
        request=LogoutSerializer,
        responses={
            200: inline_serializer(
                name="LogoutResponse",
                fields={"detail": serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = LogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        logout_user(
            user=request.user,
            raw_refresh=serializer.validated_data.get("refresh"),
            all_sessions=serializer.validated_data.get("all_sessions", False),
            request=request._request,
        )
        return Response({"detail": "Signed out successfully."}, status=status.HTTP_200_OK)


class CurrentUserView(APIView):
    """Retrieve or update safe profile attributes for the authenticated user."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(tags=["Authentication"], responses={200: UserSerializer})
    def get(self, request: Request) -> Response:
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Authentication"],
        request=SelfProfileUpdateSerializer,
        responses={200: UserSerializer},
    )
    def patch(self, request: Request) -> Response:
        serializer = SelfProfileUpdateSerializer(
            request.user,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        changed_fields = [
            key
            for key, value in serializer.validated_data.items()
            if getattr(request.user, key) != value
        ]
        serializer.save()
        if changed_fields:
            record_audit_log(
                action="user.profile_updated",
                actor=request.user,
                target_type="user",
                target_id=str(request.user.id),
                branch_id=request.user.branch_id,
                request=request._request,
                metadata={"changed_fields": changed_fields},
            )
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)


class PasswordChangeView(APIView):
    """Allow an authenticated user to change their own password."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        tags=["Authentication"],
        request=PasswordChangeSerializer,
        responses={
            200: inline_serializer(
                name="PasswordChangeResponse",
                fields={"detail": serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = PasswordChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        change_user_password(
            user=request.user,
            current_password=serializer.validated_data["current_password"],
            new_password=serializer.validated_data["new_password"],
            request=request._request,
        )
        return Response({"detail": "Password changed successfully."}, status=status.HTTP_200_OK)


class PasswordResetRequestView(APIView):
    """Initiate a single-use password reset token via email."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (PasswordResetRateThrottle,)

    @extend_schema(
        tags=["Authentication"],
        request=PasswordResetRequestSerializer,
        responses={
            200: inline_serializer(
                name="PasswordResetRequestResponse",
                fields={"detail": serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        request_password_reset(
            email=serializer.validated_data["email"],
            request=request._request,
        )
        return Response(
            {
                "detail": (
                    "If an active account exists for that email, "
                    "password reset instructions have been sent."
                )
            },
            status=status.HTTP_200_OK,
        )


class PasswordResetConfirmView(APIView):
    """Confirm a password reset token and set a new password."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (PasswordResetRateThrottle,)

    @extend_schema(
        tags=["Authentication"],
        request=PasswordResetConfirmSerializer,
        responses={
            200: inline_serializer(
                name="PasswordResetConfirmResponse",
                fields={"detail": serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        confirm_password_reset(
            raw_token=serializer.validated_data["token"],
            new_password=serializer.validated_data["new_password"],
            request=request._request,
        )
        return Response({"detail": "Password reset successfully."}, status=status.HTTP_200_OK)


class AuthorizedBranchesView(APIView):
    """List active branches the authenticated user is authorized to access."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        tags=["Accounts"],
        responses={
            200: inline_serializer(
                name="AuthorizedBranchesResponse",
                fields={
                    "all_branches_access": serializers.BooleanField(),
                    "primary_branch_id": serializers.UUIDField(allow_null=True),
                    "branches": BranchSummarySerializer(many=True),
                },
            )
        },
    )
    def get(self, request: Request) -> Response:
        branches = get_authorized_branches_queryset(request.user)
        return Response(
            {
                "all_branches_access": request.user.has_global_branch_access,
                "primary_branch_id": str(request.user.branch_id) if request.user.branch_id else None,
                "branches": BranchSummarySerializer(branches, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class PermissionCatalogView(APIView):
    """Expose canonical roles and permission matrix for RBAC management UIs."""

    permission_classes = (
        IsAuthenticated,
        require_permissions("employees.manage", "permissions.manage"),
    )

    @extend_schema(tags=["Accounts"], responses={200: PermissionCatalogSerializer})
    def get(self, request: Request) -> Response:
        return Response(
            {
                "permissions": list(ALL_PERMISSIONS),
                "roles": [{"code": value, "label": label} for value, label in UserRole.choices],
                "role_defaults": {role: list(perms) for role, perms in ROLE_DEFAULT_PERMISSIONS.items()},
            },
            status=status.HTTP_200_OK,
        )


class UserViewSet(viewsets.ModelViewSet):
    """Manage ERP user accounts, roles, permissions, and activation state."""

    queryset = User.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("employees.manage",),
        "retrieve": ("employees.manage",),
        "create": ("employees.manage",),
        "update": ("employees.manage",),
        "partial_update": ("employees.manage",),
        "destroy": ("employees.manage",),
        "activate": ("employees.manage",),
        "deactivate": ("employees.manage",),
        "assign_branch": ("employees.manage",),
    }
    filterset_fields = ("role", "is_active")
    search_fields = ("email", "full_name")
    ordering_fields = ("full_name", "email", "role", "created_at")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return User.objects.none()
        qs = User.objects.select_related("branch").prefetch_related("authorized_branches")
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(
                Q(branch_id__in=scoped_branch_ids)
                | Q(authorized_branches__id__in=scoped_branch_ids)
            ).distinct()
        return qs

    def get_object(self) -> User:
        target = (
            User.objects.select_related("branch")
            .prefetch_related("authorized_branches")
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if target is None:
            raise NotFound("User not found.")
        if not self.request.user.has_global_branch_access:
            actor_branches = self.request.user.get_authorized_branch_ids()
            target_branches = set(target.authorized_branches.values_list("id", flat=True))
            if target.branch_id:
                target_branches.add(target.branch_id)
            if target.all_branches_access or not target_branches or not target_branches.issubset(actor_branches):
                raise PermissionDenied("You do not have access to this branch user.")
        return target

    def get_serializer_class(self):
        if self.action == "create":
            return UserCreateSerializer
        if self.action in {"update", "partial_update"}:
            return UserUpdateSerializer
        if self.action == "assign_branch":
            return UserBranchAssignmentSerializer
        return UserSerializer

    @extend_schema(tags=["Accounts"], responses={201: UserSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = create_erp_user(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Accounts"], responses={200: UserSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_erp_user(
            actor=request.user,
            target=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(UserSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Accounts"], responses={204: None})
    def destroy(self, request: Request, *args, **kwargs) -> Response:
        instance = self.get_object()
        delete_erp_user(actor=request.user, target=instance, request=request._request)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(tags=["Accounts"], request=None, responses={200: UserSerializer})
    @action(detail=True, methods=["post"])
    def activate(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        updated = set_user_active_status(
            actor=request.user,
            target=instance,
            is_active=True,
            request=request._request,
        )
        return Response(UserSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Accounts"], request=None, responses={200: UserSerializer})
    @action(detail=True, methods=["post"])
    def deactivate(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        updated = set_user_active_status(
            actor=request.user,
            target=instance,
            is_active=False,
            request=request._request,
        )
        return Response(UserSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Accounts"],
        request=UserBranchAssignmentSerializer,
        responses={200: UserSerializer},
    )
    @action(detail=True, methods=["post"], url_path="assign-branch")
    def assign_branch(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        serializer = UserBranchAssignmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = assign_user_branch_and_role(
            actor=request.user,
            target=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(UserSerializer(updated).data, status=status.HTTP_200_OK)


class StaffProfileViewSet(viewsets.ModelViewSet):
    """Manage branch-scoped staff profiles, roles, and daily rest/attendance."""

    queryset = StaffProfile.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("employees.manage",),
        "retrieve": ("employees.manage",),
        "create": ("employees.manage",),
        "update": ("employees.manage",),
        "partial_update": ("employees.manage",),
        "destroy": ("employees.manage",),
        "attendance": ("employees.manage",),
    }
    filterset_fields = ("role", "today_status", "rest_day", "is_active")
    search_fields = ("full_name", "role_title", "phone")
    ordering_fields = ("full_name", "role", "created_at")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return StaffProfile.objects.none()
        qs = StaffProfile.objects.select_related("branch", "user")
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs

    def get_object(self) -> StaffProfile:
        profile = StaffProfile.objects.select_related("branch", "user").filter(
            pk=self.kwargs["pk"]
        ).first()
        if profile is None:
            raise NotFound("Staff profile not found.")
        if not self.request.user.has_global_branch_access and not self.request.user.can_access_branch(
            profile.branch_id
        ):
            raise PermissionDenied("You do not have access to this branch's staff profile.")
        return profile

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return StaffProfileWriteSerializer
        if self.action == "attendance":
            return StaffAttendanceSerializer
        return StaffProfileSerializer

    @extend_schema(tags=["Staff"], responses={201: StaffProfileSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = create_staff_profile(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(StaffProfileSerializer(profile).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Staff"], responses={200: StaffProfileSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_staff_profile(
            actor=request.user,
            profile=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(StaffProfileSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Staff"], responses={204: None})
    def destroy(self, request: Request, *args, **kwargs) -> Response:
        instance = self.get_object()
        delete_staff_profile(
            actor=request.user,
            profile=instance,
            request=request._request,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        tags=["Staff"],
        request=StaffAttendanceSerializer,
        responses={200: StaffProfileSerializer},
    )
    @action(detail=True, methods=["post"])
    def attendance(self, request: Request, pk=None) -> Response:
        instance = self.get_object()
        serializer = StaffAttendanceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = update_staff_attendance(
            actor=request.user,
            profile=instance,
            today_status=serializer.validated_data["today_status"],
            rest_day=serializer.validated_data.get("rest_day"),
            request=request._request,
        )
        return Response(StaffProfileSerializer(updated).data, status=status.HTTP_200_OK)


class AuditLogListView(generics.ListAPIView):
    """Read-only endpoint for inspecting recorded security and operational actions."""

    queryset = AuditLog.objects.none()
    serializer_class = AuditLogSerializer
    permission_classes = (IsAuthenticated, require_permissions("employees.manage"))
    filterset_fields = ("action", "target_type", "actor")
    search_fields = ("action", "actor_email", "actor_name", "target_id")
    ordering_fields = ("created_at", "action")

    @extend_schema(tags=["Accounts"])
    def get(self, request: Request, *args, **kwargs) -> Response:
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AuditLog.objects.none()
        qs = AuditLog.objects.all()
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs
