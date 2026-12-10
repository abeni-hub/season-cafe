import os
import subprocess
import sys
from pathlib import Path

import pytest
from django.conf import settings
from rest_framework.test import APIClient


@pytest.mark.django_db
def test_openapi_schema_and_docs_endpoints():
    client = APIClient()

    schema_resp = client.get("/api/v1/schema/", HTTP_ACCEPT="application/json")
    assert schema_resp.status_code == 200
    schema = schema_resp.json()
    assert schema["info"]["title"] == "SEASON CAKE ERP API"
    assert schema["info"]["version"] == "1.0.0"
    assert "/api/v1/health/" in schema["paths"]

    docs_resp = client.get("/api/v1/docs/")
    assert docs_resp.status_code == 200

    redoc_resp = client.get("/api/v1/redoc/")
    assert redoc_resp.status_code == 200


@pytest.mark.django_db
def test_cors_headers_allow_vite_frontend_and_block_unknown_origin():
    client = APIClient()

    allowed_resp = client.get("/api/v1/health/", HTTP_ORIGIN="http://localhost:5173")
    assert allowed_resp.status_code == 200
    assert allowed_resp["Access-Control-Allow-Origin"] == "http://localhost:5173"
    assert allowed_resp["Access-Control-Allow-Credentials"] == "true"

    blocked_resp = client.get("/api/v1/health/", HTTP_ORIGIN="https://untrusted.example.com")
    assert blocked_resp.status_code == 200
    assert "Access-Control-Allow-Origin" not in blocked_resp


def test_drf_and_timezone_configuration():
    from rest_framework_simplejwt.authentication import JWTAuthentication

    from apps.accounts.authentication import ActiveUserJWTAuthentication

    assert settings.TIME_ZONE == "Africa/Addis_Ababa"
    assert settings.USE_TZ is True
    assert settings.AUTH_USER_MODEL == "accounts.User"
    assert settings.REST_FRAMEWORK["EXCEPTION_HANDLER"] == "apps.core.exceptions.custom_exception_handler"
    assert settings.REST_FRAMEWORK["COERCE_DECIMAL_TO_STRING"] is True
    assert "apps.accounts.authentication.ActiveUserJWTAuthentication" in settings.REST_FRAMEWORK["DEFAULT_AUTHENTICATION_CLASSES"]
    assert issubclass(ActiveUserJWTAuthentication, JWTAuthentication)
    assert "rest_framework.permissions.IsAuthenticated" in settings.REST_FRAMEWORK["DEFAULT_PERMISSION_CLASSES"]


def test_prod_settings_reject_missing_secret_key_and_load_with_valid_env():
    backend_dir = Path(__file__).resolve().parents[3]
    clean_env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("DJANGO_", "POSTGRES_", "DB_", "CORS_", "CSRF_", "SECURE_"))
        and key != "ENABLE_API_DOCS"
    }
    clean_env["DJANGO_SETTINGS_MODULE"] = "config.settings.prod"

    fail_proc = subprocess.run(
        [sys.executable, "-c", "import django; django.setup()"],
        cwd=backend_dir,
        env=clean_env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert fail_proc.returncode != 0
    assert "DJANGO_SECRET_KEY" in fail_proc.stderr

    valid_env = {
        **clean_env,
        "DJANGO_SECRET_KEY": "x" * 50,
        "DJANGO_ALLOWED_HOSTS": "api.seasoncake.example",
        "POSTGRES_DB": "season_cake_erp",
        "POSTGRES_USER": "season_cake",
        "POSTGRES_PASSWORD": "strong-prod-password",
        "POSTGRES_HOST": "db.internal",
    }
    ok_proc = subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "import django; django.setup(); from django.conf import settings; "
                "assert settings.DEBUG is False; "
                "assert settings.DATABASES['default']['ENGINE'] == 'django.db.backends.postgresql'; "
                "assert settings.REST_FRAMEWORK['DEFAULT_RENDERER_CLASSES'] == ['rest_framework.renderers.JSONRenderer']; "
                "assert 'whitenoise.middleware.WhiteNoiseMiddleware' in settings.MIDDLEWARE; "
                "print('PROD_OK')"
            ),
        ],
        cwd=backend_dir,
        env=valid_env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert ok_proc.returncode == 0, ok_proc.stderr
    assert "PROD_OK" in ok_proc.stdout
