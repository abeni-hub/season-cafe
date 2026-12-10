import logging
from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import JsonResponse
from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)


class DomainError(APIException):
    """Base exception for domain and business-rule violations."""

    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "domain_error"
    default_detail = "A business rule prevented this operation."

    def __init__(
        self,
        message: str | None = None,
        *,
        code: str | None = None,
        details: Any = None,
        status_code: int | None = None,
    ) -> None:
        self.error_code = code or self.default_code
        self.error_details = details
        if status_code is not None:
            self.status_code = status_code
        super().__init__(detail=message or self.default_detail, code=self.error_code)


def build_error_payload(
    *,
    code: str,
    message: str,
    details: Any = None,
) -> dict[str, Any]:
    """Return the canonical API error envelope."""
    return {
        "success": False,
        "error": {
            "code": code,
            "message": message,
            "details": details,
        },
    }


def _extract_error_metadata(exc: APIException, data: Any) -> tuple[str, str, Any]:
    if isinstance(exc, DomainError):
        return exc.error_code, str(exc.detail), exc.error_details

    if isinstance(exc, DRFValidationError):
        return "validation_error", "Validation failed.", data

    if isinstance(data, dict) and "detail" in data and len(data) == 1:
        detail = data["detail"]
        code = getattr(detail, "code", None) or getattr(exc, "default_code", "error")
        return str(code), str(detail), None

    if isinstance(data, list):
        return (
            str(getattr(exc, "default_code", "error")),
            str(data[0]) if data else str(exc.default_detail),
            data,
        )

    code = str(getattr(exc, "default_code", "error"))
    message = str(getattr(exc, "default_detail", "Request failed."))
    return code, message, data


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response:
    """Normalize DRF, Django validation, and unhandled exceptions into a standard JSON envelope."""
    if isinstance(exc, DjangoValidationError):
        details = exc.message_dict if hasattr(exc, "message_dict") else exc.messages
        return Response(
            build_error_payload(
                code="validation_error",
                message="Validation failed.",
                details=details,
            ),
            status=status.HTTP_400_BAD_REQUEST,
        )

    response = drf_exception_handler(exc, context)
    if response is None:
        logger.exception("Unhandled API exception", exc_info=exc)
        return Response(
            build_error_payload(
                code="internal_server_error",
                message="An unexpected internal error occurred.",
                details=None,
            ),
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if isinstance(exc, APIException):
        code, message, details = _extract_error_metadata(exc, response.data)
    else:
        detail = response.data.get("detail") if isinstance(response.data, dict) else response.data
        code = "not_found" if response.status_code == 404 else "permission_denied" if response.status_code == 403 else "error"
        message = str(detail) if detail else "Request failed."
        details = None

    response.data = build_error_payload(code=code, message=message, details=details)
    return response


def custom_404_handler(request: Any, exception: Exception | None = None) -> JsonResponse:
    """Return a standard JSON 404 envelope for unmatched routes."""
    return JsonResponse(
        build_error_payload(
            code="not_found",
            message="The requested resource was not found.",
            details=None,
        ),
        status=status.HTTP_404_NOT_FOUND,
    )


def custom_500_handler(request: Any) -> JsonResponse:
    """Return a standard JSON 500 envelope for unhandled server errors."""
    return JsonResponse(
        build_error_payload(
            code="internal_server_error",
            message="An unexpected internal error occurred.",
            details=None,
        ),
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
