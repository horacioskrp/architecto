from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol, runtime_checkable

Realm = Literal["corp", "manager"]


class InvalidTokenError(Exception):
    """Token absent, mal formé, expiré, de mauvais issuer/audience ou mal signé.

    Le détail reste côté serveur (SEC-4) ; les dépendances traduisent cette erreur
    en `401` générique pour le client.
    """


@dataclass(frozen=True)
class CurrentUser:
    """Utilisateur authentifié, dérivé des claims d'un token validé.

    `realm` indique la population d'origine (`corp` ou `manager`). `org_id` porte
    le cloisonnement multi-tenant (rempli en P2 ; peut être `None` en attendant).
    """

    sub: str
    realm: Realm
    roles: frozenset[str] = field(default_factory=frozenset)
    email: str | None = None
    org_id: str | None = None

    def has_role(self, role: str) -> bool:
        return role in self.roles


@runtime_checkable
class TokenVerifier(Protocol):
    """Vérifie un JWT Keycloak pour un realm donné et renvoie ses claims.

    Implémentations : `KeycloakTokenVerifier` (prod, JWKS), `StaticTokenVerifier`
    (tests). Doit lever `InvalidTokenError` si le token n'est pas digne de confiance
    (signature, issuer, audience, expiration).
    """

    async def verify(self, token: str, *, realm: Realm) -> Mapping[str, Any]: ...


def get_token_verifier() -> TokenVerifier:
    """Dépendance FastAPI — surchargée au composition root (`main.py`).

    Lève volontairement si aucun verifier n'est injecté : on ne veut jamais d'un
    repli silencieux non sécurisé (même patron que `get_chat_agent`, ARC-1).
    """
    raise RuntimeError(
        "TokenVerifier non injecté : définir app.dependency_overrides[get_token_verifier]"
    )
