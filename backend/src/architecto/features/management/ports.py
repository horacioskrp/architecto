from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol


@dataclass
class OrgRecord:
    """Organisation telle que renvoyée par le store."""

    id: str
    slug: str
    name: str
    description: str | None = None
    enabled: bool = True
    color: str | None = None


@dataclass
class GrantRecord:
    """Rattachement d'un sujet à une organisation (avec rôle applicatif)."""

    id: str
    org_slug: str
    subject_sub: str
    role: str


@dataclass
class UserRecord:
    """Utilisateur du realm corp (vue issue de l'annuaire Keycloak)."""

    id: str
    username: str
    email: str | None
    enabled: bool
    # Rôles realm attribués (hors rôles techniques Keycloak). Vide si non résolu.
    roles: list[str] = field(default_factory=list)
    # Date de création (ISO 8601 UTC) dérivée de `createdTimestamp` Keycloak.
    created_at: str | None = None


@dataclass
class AuditRecord:
    """Évènement d'audit tel que renvoyé par le store (horodatage ISO)."""

    id: str
    actor_sub: str
    action: str
    target: str
    realm: str
    detail: str
    created_at: str


class OrgStore(Protocol):
    """Persistance des organisations (source de vérité SQL)."""

    def create(
        self, slug: str, name: str, description: str | None = None, color: str | None = None
    ) -> OrgRecord: ...

    def get_by_slug(self, slug: str) -> OrgRecord | None: ...

    def list_all(self) -> list[OrgRecord]: ...

    def update(
        self,
        slug: str,
        *,
        name: str | None = None,
        description: str | None = None,
        enabled: bool | None = None,
        color: str | None = None,
    ) -> OrgRecord | None:
        """Met à jour nom/description/état/couleur (partiel). `None` si le slug n'existe pas."""
        ...

    def delete(self, slug: str) -> bool:
        """Supprime la team (et ses rattachements). `False` si introuvable."""
        ...

    def clear(self) -> None: ...


class GrantStore(Protocol):
    """Persistance des rattachements utilisateur → organisation."""

    def grant(self, org_id: str, subject_sub: str, role: str) -> GrantRecord: ...

    def list_by_org(self, org_slug: str) -> list[GrantRecord]: ...

    def revoke(self, grant_id: str) -> GrantRecord | None:
        """Détache (supprime) un rattachement. Renvoie l'entrée retirée, ou `None`."""
        ...

    def clear(self) -> None: ...


class AuditStore(Protocol):
    """Journal append-only des actions de gestion."""

    def record(
        self, *, actor_sub: str, action: str, target: str, realm: str, detail: str
    ) -> None: ...

    def list_recent(self, limit: int) -> list[AuditRecord]: ...

    def clear(self) -> None: ...


class UserDirectory(Protocol):
    """Annuaire des utilisateurs corp (adossé à l'Admin API Keycloak).

    Abstraction : `KeycloakUserDirectory` en prod, un faux en tests. Toutes les
    méthodes sont asynchrones (appels réseau).
    """

    async def list_users(self, max_results: int = 100) -> list[UserRecord]: ...

    async def create_user(self, *, username: str, email: str) -> UserRecord: ...

    async def set_enabled(self, user_id: str, enabled: bool) -> None: ...

    async def assign_realm_role(self, user_id: str, role: str) -> None: ...

    async def list_realm_roles(self) -> list[tuple[str, str | None, list[str]]]:
        """Rôles realm (corp) : liste de `(nom, description, clés de permission)`.

        Les permissions sont portées par l'attribut Keycloak `permissions` du rôle.
        """
        ...

    async def create_realm_role(self, name: str, description: str | None = None) -> None:
        """Crée un rôle dans le realm corp."""
        ...

    async def update_realm_role(
        self,
        name: str,
        *,
        new_name: str | None = None,
        description: str | None = None,
        permissions: list[str] | None = None,
    ) -> None:
        """Met à jour un rôle (nom, description et/ou permissions). Partiel : `None` = inchangé."""
        ...

    async def delete_realm_role(self, name: str) -> None:
        """Supprime un rôle du realm corp."""
        ...

    async def members_of_role(self, name: str, max_results: int = 200) -> list[UserRecord]:
        """Utilisateurs portant le rôle realm `name` (pour le compteur et le garde-fou)."""
        ...
