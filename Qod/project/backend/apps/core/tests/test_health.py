import pytest
from django.db import DatabaseError
from rest_framework.test import APIClient


@pytest.mark.django_db
def test_health_check_ok():
    client = APIClient()
    response = client.get("/api/v1/health/")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "season-cake-erp-api"
    assert payload["version"] == "1.0.0"
    assert payload["database"] == "connected"
    assert payload["timezone"] == "Africa/Addis_Ababa"
    assert "timestamp" in payload


@pytest.mark.django_db
def test_health_check_ignores_invalid_bearer_header():
    client = APIClient()
    response = client.get("/api/v1/health/", HTTP_AUTHORIZATION="Bearer invalid.token.value")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


@pytest.mark.django_db
def test_health_check_returns_503_when_db_unavailable(monkeypatch):
    def failing_cursor():
        raise DatabaseError("database connection failed")

    from django.db import connections

    monkeypatch.setattr(connections["default"], "cursor", failing_cursor)
    client = APIClient()
    response = client.get("/api/v1/health/")

    assert response.status_code == 503
    payload = response.json()
    assert payload == {
        "success": False,
        "error": {
            "code": "service_unavailable",
            "message": "Database health check failed.",
            "details": {"database": "disconnected"},
        },
    }
