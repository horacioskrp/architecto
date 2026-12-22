from __future__ import annotations

from architecto.features.identity import GLOBAL_SCOPE
from architecto.features.management.keycloak_admin import UserDirectoryError
from architecto.features.management.ports import (
    AuditRecord,
    AuditStore,
    GrantRecord,
    GrantStore,
    OrgRecord,
    OrgStore,
    UserDirectory,
    UserRecord,
)
from architecto.features.management.roles_catalog import (
    CORP_REALM,
    MANAGER_REALM,
    REALM_LABELS,
    RealmRolesView,
    builtin_corp_role_names,
    builtin_corp_roles,
    builtin_manager_roles,
    merge_corp_live_roles,
    valid_permission_keys,
)


class OrganizationNotFoundError(Exception):
    """L'organisation visée (slug) n'existe pas."""


class OrganizationExistsError(Exception):
    """Une organisation porte déjà ce slug."""


class GrantNotFoundError(Exception):
    """Le rattachement visé (id) n'existe pas."""


class OrganizationActiveError(Exception):
    """La team est encore active : la désactiver avant de la supprimer."""


class DirectoryUnavailableError(Exception):
    """Aucun annuaire d'utilisateurs n'est configuré (Keycloak requis)."""


class RoleExistsError(Exception):
    """Un rôle porte déjà ce nom dans le realm corp."""


class RoleNotFoundError(Exception):
    """Le rôle visé n'existe pas dans le realm corp."""


class RoleProtectedError(Exception):
    """Rôle builtin : non modifiable/supprimable via l'API (catalogue en code)."""


class RoleInvalidPermissionError(Exception):
    """Une clé de permission demandée n'existe pas dans le catalogue."""


class ManagementService:
    """Orchestration des opérations de gestion, avec **audit systématique**.

    Chaque mutation (création d'org, octroi d'accès) écrit un évènement d'audit
    append-only : on ne peut pas administrer sans laisser de trace.
    """

    def __init__(
        self,
        orgs: OrgStore,
        grants: GrantStore,
        audit: AuditStore,
        directory: UserDirectory | None = None,
    ) -> None:
        self._orgs = orgs
        self._grants = grants
        self._audit = audit
        self._directory = directory

    def _require_directory(self) -> UserDirectory:
        if self._directory is None:
            raise DirectoryUnavailableError
        return self._directory

    # --- organisations ----------------------------------------------------------

    def create_org(
        self, *, actor_sub: str, slug: str, name: str, description: str | None = None
    ) -> OrgRecord:
        if self._orgs.get_by_slug(slug) is not None:
            raise OrganizationExistsError(slug)
        org = self._orgs.create(slug=slug, name=name, description=description)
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

    def update_org(
        self,
        *,
        actor_sub: str,
        slug: str,
        name: str | None = None,
        description: str | None = None,
        enabled: bool | None = None,
    ) -> OrgRecord:
        org = self._orgs.update(slug, name=name, description=description, enabled=enabled)
        if org is None:
            raise OrganizationNotFoundError(slug)
        fields = (("name", name), ("description", description), ("enabled", enabled))
        changed = ",".join(k for k, v in fields if v is not None)
        self._audit.record(
            actor_sub=actor_sub,
            action="org.disable" if enabled is False else "org.update",
            target=slug,
            realm="manager",
            detail=f"fields={changed}" if changed else "",
        )
        return org

    def delete_org(self, *, actor_sub: str, slug: str) -> None:
        org = self._orgs.get_by_slug(slug)
        if org is None:
            raise OrganizationNotFoundError(slug)
        if org.enabled:
            raise OrganizationActiveError(slug)
        self._orgs.delete(slug)
        self._audit.record(
            actor_sub=actor_sub,
            action="org.delete",
            target=slug,
            realm="manager",
            detail="rattachements supprimés",
        )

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

    def revoke_access(self, *, actor_sub: str, grant_id: str) -> GrantRecord:
        removed = self._grants.revoke(grant_id)
        if removed is None:
            raise GrantNotFoundError(grant_id)
        self._audit.record(
            actor_sub=actor_sub,
            action="grant.revoke",
            target=f"{removed.org_slug}:{removed.subject_sub}",
            realm="manager",
            detail=f"role={removed.role}",
        )
        return removed

    # --- utilisateurs (annuaire Keycloak) ---------------------------------------

    async def list_users(self, max_results: int = 100) -> list[UserRecord]:
        return await self._require_directory().list_users(max_results)

    async def invite_user(self, *, actor_sub: str, username: str, email: str) -> UserRecord:
        user = await self._require_directory().create_user(username=username, email=email)
        self._audit.record(
            actor_sub=actor_sub,
            action="user.invite",
            target=user.id,
            realm="corp",
            detail=f"username={username} email={email}",
        )
        return user

    async def set_user_enabled(self, *, actor_sub: str, user_id: str, enabled: bool) -> None:
        await self._require_directory().set_enabled(user_id, enabled)
        self._audit.record(
            actor_sub=actor_sub,
            action="user.enable" if enabled else "user.disable",
            target=user_id,
            realm="corp",
            detail="",
        )

    async def assign_role(self, *, actor_sub: str, user_id: str, role: str) -> None:
        await self._require_directory().assign_realm_role(user_id, role)
        self._audit.record(
            actor_sub=actor_sub,
            action="user.role",
            target=user_id,
            realm="corp",
            detail=f"role={role}",
        )

    # --- rôles & permissions (catalogue + live corp) ----------------------------

    async def list_roles(self) -> list[RealmRolesView]:
        """Rôles groupés par realm : catalogue builtin + rôles live du realm corp.

        Le realm manager est en lecture seule (non administrable par le compte).
        Le realm corp est enrichi en live quand l'annuaire répond ; en cas
        d'indisponibilité, on retombe sur le catalogue builtin (pas d'échec dur).
        """
        manager = RealmRolesView(
            realm=MANAGER_REALM,
            label=REALM_LABELS[MANAGER_REALM],
            managed=False,
            roles=builtin_manager_roles(),
        )
        corp_roles = builtin_corp_roles()
        if self._directory is not None:
            try:
                live = await self._directory.list_realm_roles()
                corp_roles = merge_corp_live_roles(live)
            except (UserDirectoryError, DirectoryUnavailableError):
                pass  # repli sur le catalogue builtin
        corp = RealmRolesView(
            realm=CORP_REALM,
            label=REALM_LABELS[CORP_REALM],
            managed=True,
            roles=corp_roles,
        )
        return [manager, corp]

    async def create_corp_role(
        self, *, actor_sub: str, name: str, description: str | None = None
    ) -> None:
        """Crée un rôle dans le realm corp (le seul administrable par le compte)."""
        directory = self._require_directory()
        existing = {n for n, _, _ in await directory.list_realm_roles()}
        if name in existing:
            raise RoleExistsError(name)
        await directory.create_realm_role(name, description)
        self._audit.record(
            actor_sub=actor_sub,
            action="role.create",
            target=name,
            realm="corp",
            detail=f"description={description}" if description else "",
        )

    async def update_corp_role(
        self,
        *,
        actor_sub: str,
        name: str,
        description: str | None = None,
        permissions: list[str] | None = None,
    ) -> None:
        """Édite un rôle **personnalisé** du realm corp (description et/ou permissions).

        Les rôles builtin sont protégés : leur description et leurs permissions
        sont la source de vérité du catalogue (en code), jamais éditables ici.
        """
        if name in builtin_corp_role_names():
            raise RoleProtectedError(name)
        if permissions is not None:
            unknown = set(permissions) - valid_permission_keys()
            if unknown:
                raise RoleInvalidPermissionError(", ".join(sorted(unknown)))
        directory = self._require_directory()
        existing = {n for n, _, _ in await directory.list_realm_roles()}
        if name not in existing:
            raise RoleNotFoundError(name)
        await directory.update_realm_role(name, description=description, permissions=permissions)
        changed = ",".join(
            k for k, v in (("description", description), ("permissions", permissions)) if v is not None
        )
        self._audit.record(
            actor_sub=actor_sub,
            action="role.update",
            target=name,
            realm="corp",
            detail=f"fields={changed}" if changed else "",
        )

    async def delete_corp_role(self, *, actor_sub: str, name: str) -> None:
        """Supprime un rôle personnalisé du realm corp (jamais un rôle builtin)."""
        if name in builtin_corp_role_names():
            raise RoleProtectedError(name)
        directory = self._require_directory()
        existing = {n for n, _, _ in await directory.list_realm_roles()}
        if name not in existing:
            raise RoleNotFoundError(name)
        await directory.delete_realm_role(name)
        self._audit.record(
            actor_sub=actor_sub,
            action="role.delete",
            target=name,
            realm="corp",
            detail="",
        )

    # --- base de connaissances (ingestion admin) --------------------------------

    def resolve_knowledge_scope(self, scope: str) -> str:
        """Traduit le scope demandé en `org_id` effectif pour l'ingestion.

        `"global"` → scope entreprise partagé ; sinon le slug doit désigner une
        team existante (sinon `OrganizationNotFoundError`). Empêche d'ingérer dans
        un scope arbitraire inexistant.
        """
        if scope in ("global", GLOBAL_SCOPE):
            return GLOBAL_SCOPE
        if self._orgs.get_by_slug(scope) is None:
            raise OrganizationNotFoundError(scope)
        return scope

    def audit_knowledge(
        self, *, actor_sub: str, action: str, scope: str, detail: str = ""
    ) -> None:
        """Journalise une action d'ingestion/suppression de connaissances (corp)."""
        self._audit.record(
            actor_sub=actor_sub,
            action=action,
            target=scope,
            realm="corp",
            detail=detail,
        )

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
