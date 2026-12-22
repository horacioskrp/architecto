from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol, runtime_checkable

Realm = Literal["corp", "manager"]

# Tenant par défaut quand aucun `org_id` n'est porté par le token (dev, auth
# désactivée, ou utilisateur non encore rattaché). Garantit un comportement
# mono-tenant cohérent sans jamais mélanger deux organisations réelles.
DEFAULT_ORG = "default"

# Scope de connaissances **partagé par toute l'entreprise** : les documents ingérés
# sous ce scope (par un admin, via la console Manager) sont lisibles par tous les
# utilisateurs corp, en plus de leur propre scope. Préfixe `__` réservé : ne peut
# pas entrer en collision avec un slug de team (slugify interdit les underscores).
GLOBAL_SCOPE = "__all__"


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
    # Permissions portées directement par le token (claim `permissions`, injecté
    # par un mapper Keycloak pour les rôles personnalisés). Les permissions des
    # rôles builtin sont résolues via le catalogue à l'enforcement.
    permissions: frozenset[str] = field(default_factory=frozenset)

    def has_role(self, role: str) -> bool:
        return role in self.roles

    @property
    def org_scope(self) -> str:
        """Clé de cloisonnement multi-tenant : `org_id` si présent, sinon défaut."""
        return self.org_id or DEFAULT_ORG


class MembershipResolver(Protocol):
    """Résout les **teams** auxquelles un sujet est rattaché (via les grants).

    Abstraction consommée par la feature `chat` pour composer les scopes de
    lecture RAG. L'implémentation SQL (adossée à `AccessGrant`) vit dans
    `features/management` et est injectée au composition root (comme les autres
    ports), afin que `chat` ne dépende pas d'une couche concrète.
    """

    def team_slugs(self, subject_sub: str) -> list[str]: ...


def get_membership_resolver() -> MembershipResolver:
    """Dépendance FastAPI — surchargée au composition root (`main.py`).

    Lève si aucun resolver n'est injecté (pas de repli silencieux), comme les
    autres ports du projet.
    """
    raise RuntimeError(
        "MembershipResolver non injecté : définir "
        "app.dependency_overrides[get_membership_resolver]"
    )


def knowledge_read_scopes(user: CurrentUser, resolver: MembershipResolver) -> list[str]:
    """Scopes de lecture de la base de connaissances pour `user`.

    = son organisation (`org_scope`) + la **KB entreprise** partagée
    (`GLOBAL_SCOPE`) + **toutes** ses teams (un employé peut appartenir à
    plusieurs teams). Dédupliqué en préservant l'ordre.
    """
    scopes = [user.org_scope, GLOBAL_SCOPE, *resolver.team_slugs(user.sub)]
    return list(dict.fromkeys(scopes))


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
