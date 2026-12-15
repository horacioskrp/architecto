from __future__ import annotations

from architecto.features.management.ports import (
    AuditRecord,
    AuditStore,
    GrantRecord,
    GrantStore,
    OrgRecord,
    OrgStore,
)


class OrganizationNotFoundError(Exception):
    """L'organisation visée (slug) n'existe pas."""


class OrganizationExistsError(Exception):
    """Une organisation porte déjà ce slug."""


class ManagementService:
    """Orchestration des opérations de gestion, avec **audit systématique**.

    Chaque mutation (création d'org, octroi d'accès) écrit un évènement d'audit
    append-only : on ne peut pas administrer sans laisser de trace.
    """

    def __init__(self, orgs: OrgStore, grants: GrantStore, audit: AuditStore) -> None:
        self._orgs = orgs
        self._grants = grants
        self._audit = audit

    # --- organisations ----------------------------------------------------------

    def create_org(self, *, actor_sub: str, slug: str, name: str) -> OrgRecord:
        if self._orgs.get_by_slug(slug) is not None:
            raise OrganizationExistsError(slug)
        org = self._orgs.create(slug=slug, name=name)
        self._audit.record(
            actor_sub=actor_sub,
            action="org.create",
            target=slug,
            realm="manager",
            detail=f"name={name}",
        )
        return org

    def list_orgs(self) -> list[OrgRecord]:
        return self._orgs.list_all()

    # --- rattachements (grants) -------------------------------------------------

    def grant_access(
        self, *, actor_sub: str, org_slug: str, subject_sub: str, role: str
    ) -> GrantRecord:
        org = self._orgs.get_by_slug(org_slug)
        if org is None:
            raise OrganizationNotFoundError(org_slug)
        grant = self._grants.grant(org_id=org.id, subject_sub=subject_sub, role=role)
        self._audit.record(
            actor_sub=actor_sub,
            action="grant.create",
            target=f"{org_slug}:{subject_sub}",
            realm="manager",
            detail=f"role={role}",
        )
        return grant

    def list_grants(self, org_slug: str) -> list[GrantRecord]:
        return self._grants.list_by_org(org_slug)

    # --- audit ------------------------------------------------------------------

    def list_audit(self, limit: int = 100) -> list[AuditRecord]:
        return self._audit.list_recent(limit)


def get_management_service() -> ManagementService:
    """Dépendance FastAPI — surchargée au composition root (`main.py`).

    Lève si aucun service n'est injecté (pas de repli silencieux), comme les autres
    ports du projet.
    """
    raise RuntimeError(
        "ManagementService non injecté : définir "
        "app.dependency_overrides[get_management_service]"
    )
