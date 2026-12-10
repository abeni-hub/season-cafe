from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import (
    NotAuthenticated,
    PermissionDenied,
    ValidationError,
)
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory
from rest_framework.views import APIView

from apps.core.exceptions import DomainError, custom_exception_handler


def test_unmatched_route_returns_standard_404_json():
    client = APIClient()
    response = client.get("/api/v1/nonexistent-endpoint/")

    assert response.status_code == 404
    assert response.json() == {
        "success": False,
        "error": {
            "code": "not_found",
            "message": "The requested resource was not found.",
            "details": None,
        },
    }


def test_method_not_allowed_returns_standard_error_envelope():
    client = APIClient()
    response = client.post("/api/v1/health/", data={}, format="json")

    assert response.status_code == 405
    payload = response.json()
    assert payload["success"] is False
    assert payload["error"]["code"] == "method_not_allowed"
    assert "POST" in payload["error"]["message"]
    assert payload["error"]["details"] is None


def test_custom_exception_handler_normalizes_validation_and_domain_errors():
    factory = APIRequestFactory()
    request = factory.get("/api/v1/test/")
    context = {"view": APIView(), "request": request}

    drf_val_resp = custom_exception_handler(
        ValidationError({"amount": ["Must be positive."]}),
        context,
    )
    assert drf_val_resp.status_code == 400
    assert drf_val_resp.data["success"] is False
    assert drf_val_resp.data["error"]["code"] == "validation_error"
    assert drf_val_resp.data["error"]["message"] == "Validation failed."
    assert "amount" in drf_val_resp.data["error"]["details"]

    django_val_resp = custom_exception_handler(
        DjangoValidationError({"quantity": ["Must be greater than zero."]}),
        context,
    )
    assert django_val_resp.status_code == 400
    assert django_val_resp.data["error"]["code"] == "validation_error"
    assert "quantity" in django_val_resp.data["error"]["details"]

    domain_resp = custom_exception_handler(
        DomainError(
            "Insufficient stock at Bole Café.",
            code="insufficient_stock",
            details={"available": 2, "requested": 5},
            status_code=409,
        ),
        context,
    )
    assert domain_resp.status_code == 409
    assert domain_resp.data == {
        "success": False,
        "error": {
            "code": "insufficient_stock",
            "message": "Insufficient stock at Bole Café.",
            "details": {"available": 2, "requested": 5},
        },
    }


def test_custom_exception_handler_normalizes_auth_and_500_without_leaking_tracebacks():
    factory = APIRequestFactory()
    context = {"view": APIView(), "request": factory.get("/api/v1/test/")}

    unauth_resp = custom_exception_handler(NotAuthenticated(), context)
    assert unauth_resp.status_code == 401
    assert unauth_resp.data["success"] is False
    assert unauth_resp.data["error"]["code"] == "not_authenticated"

    perm_resp = custom_exception_handler(PermissionDenied("Branch locked."), context)
    assert perm_resp.status_code == 403
    assert perm_resp.data == {
        "success": False,
        "error": {
            "code": "permission_denied",
            "message": "Branch locked.",
            "details": None,
        },
    }

    unhandled_resp = custom_exception_handler(RuntimeError("sensitive db detail"), context)
    assert isinstance(unhandled_resp, Response)
    assert unhandled_resp.status_code == 500
    assert unhandled_resp.data == {
        "success": False,
        "error": {
            "code": "internal_server_error",
            "message": "An unexpected internal error occurred.",
            "details": None,
        },
    }
