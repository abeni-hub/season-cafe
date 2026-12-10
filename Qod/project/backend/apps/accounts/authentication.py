from drf_spectacular.extensions import OpenApiAuthenticationExtension
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken
from rest_framework_simplejwt.tokens import Token

from apps.accounts.models import User


class ActiveUserJWTAuthentication(JWTAuthentication):
    """Enforce active-account and token_version checks on every JWT request."""

    def get_user(self, validated_token: Token) -> User:
        user = super().get_user(validated_token)
        if not user.is_active:
            raise AuthenticationFailed(
                "User account is deactivated.",
                code="account_inactive",
            )
        token_version = validated_token.get("tv")
        if token_version is None or token_version != user.token_version:
            raise InvalidToken(
                "Token has been invalidated. Please sign in again.",
            )
        return user


class ActiveUserJWTScheme(OpenApiAuthenticationExtension):
    """Register Bearer JWT security scheme for drf-spectacular."""

    target_class = "apps.accounts.authentication.ActiveUserJWTAuthentication"
    name = "jwtAuth"

    def get_security_definition(self, auto_schema):
        return {
            "type": "http",
            "scheme": "bearer",
            "bearerFormat": "JWT",
        }
