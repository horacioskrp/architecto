from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from functools import lru_cache
from typing import Any

from fastapi import Depends, Request
from fastapi import status as http_status
from fastapi.exceptions import HTTPException

from architecto.core.config import settings
from architecto.features.identity.keycloak import KeycloakTokenVerifier
from architecto.features.identity.ports import (
    CurrentUser,
    InvalidTokenError,
    Realm,
    TokenVerifier,
    get_token_verifier,
)

# Rôles « socle » par realm.
CORP_ACCESS_ROLE = "copilot-user"

# Utilisateurs de dev renvoyés quand AUTH_ENABLED=false (parité avec le rate limiting
# opt-in) : le workflow local et les tests existants restent sans token.
_DEV_CORP_USER = CurrentUser(
    sub="dev-user", realm="corp", roles=frozenset({CORP_ACCESS_ROLE}), email="dev@local"
)
_DEV_MANAGER_USER = CurrentUser(
    sub="dev-admin",
    realm="manager",
    roles=frozenset({"platform-admin", "user-manager", "auditor"}),
    email="admin@local",
)


@lru_cache(maxsize=1)
def get_keycloak_verifier() -> KeycloakTokenVerifier:
    """Singleton injecté au composition root (partage le cache JWKS entre requêtes)."""
    return KeycloakTokenVerifier()


def _bearer_token(request: Request) -> str:
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=http_status.HTTP_401_UNAUTHORIZED,
            detail="Authentification requise",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return token.strip()


def _realm_roles(claims: Mapping[str, Any]) -> frozenset[str]:
    access = claims.get("realm_access") or {}
    roles = access.get("roles") or []
    return frozenset(str(r) for r in roles)


def _to_current_user(claims: Mapping[str, Any], *, realm: Realm) -> CurrentUser:
    return CurrentUser(
        sub=str(claims.get("sub", "")),
        realm=realm,
        roles=_realm_roles(claims),
        email=claims.get("email"),
        org_id=claims.get("org_id"),
    )


async def _authenticate(request: Request, verifier: TokenVerifier, realm: Realm) -> CurrentUser:
    token = _bearer_token(request)
    try:
        claims = await verifier.verify(token, realm=realm)
    except InvalidTokenError as exc:
        raise HTTPException(
            status_code=http_status.HTTP_401_UNAUTHORIZED,
            detail="Token invalide",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    return _to_current_user(claims, realm=realm)


async def require_corp_user(
    request: Request,
    verifier: TokenVerifier = Depends(get_token_verifier),  # noqa: B008 — dépendance FastAPI
) -> CurrentUser:
    """Exige un utilisateur du realm corp avec le rôle d'accès à l'app."""
    if not settings.auth.enabled:
        return _DEV_CORP_USER
    user = await _authenticate(request, verifier, "corp")
    if not user.has_role(CORP_ACCESS_ROLE):
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN, detail="Accès non autorisé"
        )
    return user


def require_manager(
    *required_roles: str,
) -> Callable[..., Awaitable[CurrentUser]]:
    """Fabrique une dépendance exigeant un admin du realm manager.

    Si des rôles sont fournis, l'utilisateur doit en posséder **au moins un**.
    """

    async def dependency(
        request: Request,
        verifier: TokenVerifier = Depends(get_token_verifier),  # noqa: B008
    ) -> CurrentUser:
        if not settings.auth.enabled:
            return _DEV_MANAGER_USER
        user = await _authenticate(request, verifier, "manager")
        if required_roles and not (set(required_roles) & user.roles):
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN, detail="Rôle insuffisant"
            )
        return user

    return dependency
