from typing import ClassVar

from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import IsOwnerOrSuperadmin, get_authorized_branches_queryset
from apps.branches.models import Branch
from apps.branches.serializers import (
    BranchOperationalSettingsSerializer,
    BranchSerializer,
    BranchWriteSerializer,
)
from apps.branches.services import (
    create_branch_with_settings,
    get_or_create_branch_settings,
    update_branch_record,
    update_branch_settings,
)


class BranchViewSet(viewsets.ModelViewSet):
    """Manage branches and branch-specific operational settings."""

    queryset = Branch.objects.none()
    http_method_names = ("get", "post", "patch", "head", "options")
    search_fields = ("code", "name", "name_am", "address")
    filterset_fields = ("branch_type", "is_active")
    ordering_fields = ("code", "name", "created_at")

    permission_classes_by_action: ClassVar[dict[str, tuple]] = {
        "create": (IsAuthenticated, IsOwnerOrSuperadmin),
        "partial_update": (IsAuthenticated, IsOwnerOrSuperadmin),
    }

    def get_permissions(self):
        perms = self.permission_classes_by_action.get(self.action)
        if perms:
            return [perm() for perm in perms]
        return [IsAuthenticated()]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Branch.objects.none()

        user = self.request.user
        include_inactive = (
            self.request.query_params.get("include_inactive", "").lower() == "true"
            and user.has_global_branch_access
        )
        if include_inactive:
            qs = Branch.objects.all()
        else:
            qs = get_authorized_branches_queryset(user)
        return qs.select_related("operational_settings", "manager")

    def get_object(self) -> Branch:
        # Look up by PK first so cross-branch access raises explicit 403 Forbidden instead of 404.
        branch = Branch.objects.select_related("operational_settings", "manager").filter(
            pk=self.kwargs["pk"]
        ).first()
        if branch is None:
            from rest_framework.exceptions import NotFound

            raise NotFound("Branch not found.")

        if branch.is_active:
            if not self.request.user.can_access_branch(branch.id):
                raise PermissionDenied("You do not have access to this branch.")
        elif not self.request.user.has_global_branch_access:
            raise PermissionDenied("You do not have access to inactive branches.")
        return branch

    def get_serializer_class(self):
        if self.action in {"create", "partial_update"}:
            return BranchWriteSerializer
        return BranchSerializer

    @extend_schema(tags=["Branches"], responses={201: BranchSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        if not request.user.has_global_branch_access:
            raise PermissionDenied("Only global Superadmin / Owner accounts can create branches.")
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        branch = create_branch_with_settings(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(BranchSerializer(branch).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Branches"], responses={200: BranchSerializer})
    def partial_update(self, request: Request, *args, **kwargs) -> Response:
        branch = self.get_object()
        serializer = self.get_serializer(branch, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data.pop("operational_settings", None)
        updated = update_branch_record(
            actor=request.user,
            branch=branch,
            validated_data=data,
            request=request._request,
        )
        return Response(BranchSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Branches"],
        request=BranchOperationalSettingsSerializer,
        responses={200: BranchOperationalSettingsSerializer},
    )
    @action(detail=True, methods=["get", "patch"], url_path="settings")
    def branch_settings(self, request: Request, pk=None) -> Response:
        branch = self.get_object()
        if request.method == "GET":
            settings_obj = get_or_create_branch_settings(branch)
            return Response(
                BranchOperationalSettingsSerializer(settings_obj).data,
                status=status.HTTP_200_OK,
            )

        if not (request.user.is_owner_or_superadmin or request.user.has_erp_permission("employees.manage")):
            raise PermissionDenied("You do not have permission to update branch settings.")

        settings_obj = get_or_create_branch_settings(branch)
        serializer = BranchOperationalSettingsSerializer(
            settings_obj,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        updated = update_branch_settings(
            actor=request.user,
            branch=branch,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(
            BranchOperationalSettingsSerializer(updated).data,
            status=status.HTTP_200_OK,
        )
