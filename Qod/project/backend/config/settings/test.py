from .base import *
from .base import DATABASES, REST_FRAMEWORK, env_bool

DEBUG = False
SECRET_KEY = "test-only-season-cake-erp-secret-key-do-not-use-in-prod"
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
CORS_ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
ENABLE_API_DOCS = True
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

if not env_bool("USE_POSTGRES_FOR_TESTS", False):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": ":memory:",
        }
    }

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_THROTTLE_CLASSES": [],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "10000/min",
        "user": "10000/min",
        "login": "10000/min",
        "password_reset": "10000/min",
    },
}
