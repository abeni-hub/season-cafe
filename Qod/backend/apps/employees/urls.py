from django.urls import path

from .views import (
    EmployeeDetailView,
    EmployeeListCreateView,
    EmployeePermissionsView,
)

urlpatterns = [
    path("employees/", EmployeeListCreateView.as_view(), name="employee-list"),
    path("employees/<uuid:employee_id>/", EmployeeDetailView.as_view(), name="employee-detail"),
    path("employees/<uuid:employee_id>/permissions/", EmployeePermissionsView.as_view(), name="employee-permissions"),
]
