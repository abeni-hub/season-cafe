from django.db.models import Q
from rest_framework.response import Response

from apps.accounts.models import User
from apps.accounts.serializers import (
    EmployeeCreateSerializer,
    EmployeePermissionsSerializer,
    EmployeeUpdateSerializer,
)
from apps.core.api import RoleAPIView
from apps.core.errors import DomainError
from apps.core.serializers import employee_dict
from apps.employees.services import (
    create_employee,
    update_employee,
    update_employee_permissions,
)


class EmployeeListCreateView(RoleAPIView):
    authorization = "employees.manage"

    def get(self, request):
        queryset = User.objects.all()
        role = request.query_params.get("role")
        if role:
            queryset = queryset.filter(role=role)
        active = request.query_params.get("active")
        if active in {"true", "1"}:
            queryset = queryset.filter(is_active=True)
        elif active in {"false", "0"}:
            queryset = queryset.filter(is_active=False)
        search = request.query_params.get("search")
        if search:
            queryset = queryset.filter(Q(name__icontains=search) | Q(email__icontains=search))
        return self.paginate(request, queryset.order_by("name"), employee_dict)

    def post(self, request):
        serializer = EmployeeCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        employee = create_employee(
            name=data["name"],
            email=data["email"],
            password=data["password"],
            role=data["role"],
            actor=request.user,
        )
        return Response(employee_dict(employee), status=201)


class EmployeeDetailView(RoleAPIView):
    authorization = "employees.manage"

    def get(self, request, employee_id):
        employee = User.objects.filter(pk=employee_id).first()
        if employee is None:
            raise DomainError("Employee not found.")
        return Response(employee_dict(employee))

    def patch(self, request, employee_id):
        serializer = EmployeeUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        employee = update_employee(
            employee_id=employee_id,
            actor=request.user,
            name=data.get("name"),
            role=data.get("role"),
            is_active=data.get("isActive"),
        )
        return Response(employee_dict(employee))


class EmployeePermissionsView(RoleAPIView):
    authorization = ["employees.manage", "permissions.manage"]

    def patch(self, request, employee_id):
        serializer = EmployeePermissionsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        employee = update_employee_permissions(
            employee_id=employee_id,
            granted_permissions=data.get("grantedPermissions", []),
            revoked_permissions=data.get("revokedPermissions", []),
            actor=request.user,
        )
        return Response(employee_dict(employee))
