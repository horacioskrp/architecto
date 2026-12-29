from __future__ import annotations

from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

from architecto.core.config import settings
from architecto.features.management.keycloak_admin import KeycloakUserDirectory
from architecto.features.management.models import AccessGrant, AuditEvent, Organization
from architecto.features.management.ports import AuditRecord, GrantRecord, OrgRecord
from architecto.features.management.service import ManagementService


def _org_record(org: Organization) -> OrgRecord:
    """Mappe une ligne ORM `Organization` vers le DTO de port `OrgRecord`."""
    return OrgRecord(str(org.id), org.slug, org.name, org.description, org.enabled, org.color)


class SqlOrgStore:
    """Store SQL des organisations (moteur SQLAlchemy synchrone)."""

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def create(
        self, slug: str, name: str, description: str | None = None, color: str | None = None
    ) -> OrgRecord:
        with Session(self._engine) as session:
            org = Organization(slug=slug, name=name, description=description, color=color)
            session.add(org)
            session.commit()
            return _org_record(org)

    def get_by_slug(self, slug: str) -> OrgRecord | None:
        with Session(self._engine) as session:
            org = session.scalar(select(Organization).where(Organization.slug == slug))
            return None if org is None else _org_record(org)

    def list_all(self) -> list[OrgRecord]:
        with Session(self._engine) as session:
            rows = session.scalars(
                select(Organization).order_by(Organization.created_at.desc())
            ).all()
            return [_org_record(o) for o in rows]

    def update(
        self,
        slug: str,
        *,
        name: str | None = None,
        description: str | None = None,
        enabled: bool | None = None,
        color: str | None = None,
    ) -> OrgRecord | None:
        with Session(self._engine) as session:
            org = session.scalar(select(Organization).where(Organization.slug == slug))
            if org is None:
                return None
            if name is not None:
                org.name = name
            if description is not None:
                org.description = description or None
            if enabled is not None:
                org.enabled = enabled
            if color is not None:
                org.color = color
            session.commit()
            return _org_record(org)

    def delete(self, slug: str) -> bool:
        with Session(self._engine) as session:
            org = session.scalar(select(Organization).where(Organization.slug == slug))
            if org is None:
                return False
            # Retire d'abord les rattachements (indépendant du CASCADE SGBD).
            session.execute(delete(AccessGrant).where(AccessGrant.org_id == org.id))
            session.delete(org)
            session.commit()
            return True

    def clear(self) -> None:
        with Session(self._engine) as session:
            session.execute(delete(Organization))
            session.commit()


class SqlGrantStore:
    """Store SQL des rattachements (upsert par org + sujet)."""

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def grant(self, org_id: str, subject_sub: str, role: str) -> GrantRecord:
        with Session(self._engine) as session:
            existing = session.scalar(
                select(AccessGrant).where(
                    AccessGrant.org_id == int(org_id),
                    AccessGrant.subject_sub == subject_sub,
                )
            )
            if existing is None:
                existing = AccessGrant(
                    org_id=int(org_id), subject_sub=subject_sub, role=role
                )
                session.add(existing)
            else:
                existing.role = role
            session.flush()
            slug = session.get(Organization, int(org_id)).slug
            session.commit()
            return GrantRecord(str(existing.id), slug, subject_sub, role)

    def list_by_org(self, org_slug: str) -> list[GrantRecord]:
        with Session(self._engine) as session:
            rows = session.execute(
                select(AccessGrant, Organization.slug)
                .join(Organization, AccessGrant.org_id == Organization.id)
                .where(Organization.slug == org_slug)
                .order_by(AccessGrant.created_at.desc())
            ).all()
            return [
                GrantRecord(str(g.id), slug, g.subject_sub, g.role) for g, slug in rows
            ]

    def revoke(self, grant_id: str) -> GrantRecord | None:
        with Session(self._engine) as session:
            grant = session.get(AccessGrant, int(grant_id))
            if grant is None:
                return None
            slug = session.get(Organization, grant.org_id).slug
            record = GrantRecord(str(grant.id), slug, grant.subject_sub, grant.role)
            session.delete(grant)
            session.commit()
            return record

    def clear(self) -> None:
        with Session(self._engine) as session:
            session.execute(delete(AccessGrant))
            session.commit()


class SqlMembershipResolver:
    """Résout les teams (slugs) d'un sujet via la table `access_grants`.

    Implémente le port `identity.MembershipResolver` ; injecté au composition
    root pour que la feature `chat` compose les scopes de lecture RAG multi-team
    sans dépendre de `management`.
    """

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def team_slugs(self, subject_sub: str) -> list[str]:
        with Session(self._engine) as session:
            rows = session.scalars(
                select(Organization.slug)
                .join(AccessGrant, AccessGrant.org_id == Organization.id)
                .where(AccessGrant.subject_sub == subject_sub)
                .order_by(Organization.slug)
            ).all()
            return list(rows)


class SqlAuditStore:
    """Journal d'audit append-only (table `audit_events`)."""

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def record(
        self, *, actor_sub: str, action: str, target: str, realm: str, detail: str
    ) -> None:
        with Session(self._engine) as session:
            session.add(
                AuditEvent(
                    actor_sub=actor_sub,
                    action=action,
                    target=target,
                    realm=realm,
                    detail=detail,
                )
            )
            session.commit()

    def list_recent(self, limit: int) -> list[AuditRecord]:
        with Session(self._engine) as session:
            rows = session.scalars(
                select(AuditEvent)
                .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
                .limit(limit)
            ).all()
            return [
                AuditRecord(
                    id=str(r.id),
                    actor_sub=r.actor_sub,
                    action=r.action,
                    target=r.target,
                    realm=r.realm,
                    detail=r.detail,
                    created_at=r.created_at.isoformat(),
                )
                for r in rows
            ]

    def clear(self) -> None:
        with Session(self._engine) as session:
            session.execute(delete(AuditEvent))
            session.commit()


def build_default_service() -> ManagementService:
    """Fabrique injectée au composition root : stores SQL + annuaires Keycloak.

    L'annuaire manager n'est câblé que si un service-account manager est
    configuré (`AUTH_MANAGER_ADMIN_SA_*`) ; sinon le realm manager reste en
    lecture seule (repli sur le catalogue builtin).
    """
    from architecto.core.config import settings

    manager_directory = None
    if settings.auth.manager_admin_configured:
        manager_directory = KeycloakUserDirectory(realm=settings.auth.manager_realm)
    return ManagementService(
        SqlOrgStore(),
        SqlGrantStore(),
        SqlAuditStore(),
        KeycloakUserDirectory(),
        manager_directory=manager_directory,
    )
