from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass
class OrgRecord:
    """Organisation telle que renvoyée par le store."""

    id: str
    slug: str
    name: str


@dataclass
class GrantRecord:
    """Rattachement d'un sujet à une organisation (avec rôle applicatif)."""

    id: str
    org_slug: str
    subject_sub: str
    role: str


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

    def create(self, slug: str, name: str) -> OrgRecord: ...

    def get_by_slug(self, slug: str) -> OrgRecord | None: ...

    def list_all(self) -> list[OrgRecord]: ...

    def clear(self) -> None: ...


class GrantStore(Protocol):
    """Persistance des rattachements utilisateur → organisation."""

    def grant(self, org_id: str, subject_sub: str, role: str) -> GrantRecord: ...

    def list_by_org(self, org_slug: str) -> list[GrantRecord]: ...

    def clear(self) -> None: ...


class AuditStore(Protocol):
    """Journal append-only des actions de gestion."""

    def record(
        self, *, actor_sub: str, action: str, target: str, realm: str, detail: str
    ) -> None: ...

    def list_recent(self, limit: int) -> list[AuditRecord]: ...

    def clear(self) -> None: ...
