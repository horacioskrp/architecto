from __future__ import annotations

import secrets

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
    builtin_corp_roles,
    builtin_manager_roles,
    builtin_role_names,
    merge_live_roles,
    valid_permission_keys,
)

# Palette d'identité des teams (hex `#RRGGBB`, lisible clair + sombre). Sert de
# repli aléatoire quand aucune couleur n'est fournie à la création.
TEAM_COLOR_PALETTE: tuple[str, ...] = (
    "#6366f1",  # indigo
    "#06b6d4",  # cyan
    "#10b981",  # émeraude
    "#f59e0b",  # ambre
    "#ec4899",  # rose
    "#8b5cf6",  # violet
    "#ef4444",  # rouge
    "#14b8a6",  # teal
    "#3b82f6",  # bleu
    "#a855f7",  # pourpre
)


def random_team_color() -> str:
    """Couleur aléatoire de la palette (quand l'utilisateur n'en choisit pas)."""
    return secrets.choice(TEAM_COLOR_PALETTE)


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
    """Rôle builtin : nom/description non modifiables ni suppression (catalogue en code).

    Les **permissions** d'un rôle builtin restent, elles, éditables (ajout/retrait).
    """


class RoleLockoutError(Exception):
    """Édition refusée car elle verrouillerait l'administration de la plateforme.

    Garde-fou : `platform-admin` doit toujours conserver `roles:update`, sinon
    plus personne ne pourrait rééditer les permissions des rôles.
    """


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
        manager_directory: UserDirectory | None = None,
    ) -> None:
        self._orgs = orgs
        self._grants = grants
        self._audit = audit
        # Annuaire corp (utilisateurs + rôles corp) et annuaire manager (rôles du
        # realm manager, optionnel : présent seulement si le SA manager est
        # configuré). Les opérations utilisateurs restent corp-only.
        self._directory = directory
        self._manager_directory = manager_directory

    def _require_directory(self) -> UserDirectory:
        if self._directory is None:
            raise DirectoryUnavailableError
        return self._directory

    def _directory_for(self, realm: str) -> UserDirectory:
        """Annuaire administrant un realm donné (corp ou manager)."""
        directory = self._manager_directory if realm == MANAGER_REALM else self._directory
        if directory is None:
            raise DirectoryUnavailableError
        return directory

    # --- organisations ----------------------------------------------------------

    def create_org(
        self,
        *,
        actor_sub: str,
        slug: str,
        name: str,
        description: str | None = None,
        color: str | None = None,
    ) -> OrgRecord:
        if self._orgs.get_by_slug(slug) is not None:
            raise OrganizationExistsError(slug)
        # Aucune couleur choisie → repli aléatoire de la palette.
        color = color or random_team_color()
        org = self._orgs.create(slug=slug, name=name, description=description, color=color)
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
        color: str | None = None,
    ) -> OrgRecord:
        org = self._orgs.update(
            slug, name=name, description=description, enabled=enabled, color=color
        )
        if org is None:
            raise OrganizationNotFoundError(slug)
        fields = (
            ("name", name),
            ("description", description),
            ("enabled", enabled),
            ("color", color),
        )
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

    async def _roles_for_realm(
        self, realm: str, directory: UserDirectory | None, builtin: list
    ) -> tuple[list, bool]:
        """Rôles d'un realm (builtin enrichis du live) + drapeau `managed`.

        `managed` vaut vrai si un annuaire administre ce realm. En cas
        d'indisponibilité ponctuelle, on retombe sur le catalogue builtin sans
        échec dur, mais le realm reste déclaré `managed`.
        """
        roles = builtin
        if directory is not None:
            try:
                live = await directory.list_realm_roles()
                roles = merge_live_roles(realm, live)
            except (UserDirectoryError, DirectoryUnavailableError):
                pass  # repli sur le catalogue builtin
        return roles, directory is not None

    async def list_roles(self) -> list[RealmRolesView]:
        """Rôles groupés par realm : catalogue builtin + rôles live de chaque realm.

        Chaque realm est administrable (`managed`) dès qu'un annuaire lui est
        rattaché. Le realm manager l'est seulement si le service-account manager
        est configuré ; sinon il reste en lecture seule (repli builtin).
        """
        manager_roles, manager_managed = await self._roles_for_realm(
            MANAGER_REALM, self._manager_directory, builtin_manager_roles()
        )
        corp_roles, corp_managed = await self._roles_for_realm(
            CORP_REALM, self._directory, builtin_corp_roles()
        )
        return [
            RealmRolesView(
                realm=MANAGER_REALM,
                label=REALM_LABELS[MANAGER_REALM],
                managed=manager_managed,
                roles=manager_roles,
            ),
            RealmRolesView(
                realm=CORP_REALM,
                label=REALM_LABELS[CORP_REALM],
                managed=corp_managed,
                roles=corp_roles,
            ),
        ]

    async def create_role(
        self,
        *,
        actor_sub: str,
        realm: str,
        name: str,
        description: str | None = None,
        permissions: list[str] | None = None,
    ) -> None:
        """Crée un rôle personnalisé dans un realm administrable (corp ou manager).

        Les permissions (optionnelles) sont validées contre le catalogue **du realm**
        puis appliquées à la création, comme une édition immédiate.
        """
        if permissions:
            unknown = set(permissions) - valid_permission_keys(realm)
            if unknown:
                raise RoleInvalidPermissionError(", ".join(sorted(unknown)))
        directory = self._directory_for(realm)
        existing = {n for n, _, _ in await directory.list_realm_roles()}
        if name in existing:
            raise RoleExistsError(name)
        await directory.create_realm_role(name, description)
        if permissions:
            await directory.update_realm_role(name, permissions=permissions)
        self._audit.record(
            actor_sub=actor_sub,
            action="role.create",
            target=name,
            realm=realm,
            detail=", ".join(
                p
                for p in (
                    f"description={description}" if description else "",
                    f"permissions={len(permissions)}" if permissions else "",
                )
                if p
            ),
        )

    async def update_role(
        self,
        *,
        actor_sub: str,
        realm: str,
        name: str,
        new_name: str | None = None,
        description: str | None = None,
        permissions: list[str] | None = None,
    ) -> None:
        """Édite un rôle d'un realm (nom, description et/ou permissions).

        Rôles **personnalisés** : nom, description et permissions tous éditables
        (renommer conserve l'id Keycloak, donc les attributions aux utilisateurs).

        Rôles **builtin** : seules les **permissions** sont éditables ; leur nom et
        leur description restent la source de vérité du catalogue (en code). Toute
        tentative de renommage/changement de description d'un builtin est refusée.

        Garde-fou : `platform-admin` doit conserver `roles:update` (sinon plus
        personne ne pourrait rééditer les permissions). Les permissions sont
        validées contre le catalogue **du realm** visé.
        """
        is_builtin = name in builtin_role_names(realm)
        rename = new_name is not None and new_name != name
        if is_builtin:
            # Builtin : permissions uniquement (nom/description = catalogue).
            if rename or description is not None:
                raise RoleProtectedError(name)
            if permissions is None:
                raise RoleProtectedError(name)
            if (
                realm == MANAGER_REALM
                and name == "platform-admin"
                and "roles:update" not in set(permissions)
            ):
                raise RoleLockoutError(name)
        if permissions is not None:
            unknown = set(permissions) - valid_permission_keys(realm)
            if unknown:
                raise RoleInvalidPermissionError(", ".join(sorted(unknown)))
        directory = self._directory_for(realm)
        existing = {n for n, _, _ in await directory.list_realm_roles()}
        if name not in existing:
            raise RoleNotFoundError(name)
        if rename:
            if new_name in builtin_role_names(realm):
                raise RoleProtectedError(new_name)
            if new_name in existing:
                raise RoleExistsError(new_name)
        await directory.update_realm_role(
            name,
            new_name=new_name if rename else None,
            description=description,
            permissions=permissions,
        )
        changed = ",".join(
            k
            for k, v in (
                ("name", new_name if rename else None),
                ("description", description),
                ("permissions", permissions),
            )
            if v is not None
        )
        self._audit.record(
            actor_sub=actor_sub,
            action="role.update",
            target=new_name if rename else name,
            realm=realm,
            detail=f"fields={changed}" if changed else "",
        )

    async def delete_role(self, *, actor_sub: str, realm: str, name: str) -> None:
        """Supprime un rôle personnalisé d'un realm (jamais un rôle builtin)."""
        if name in builtin_role_names(realm):
            raise RoleProtectedError(name)
        directory = self._directory_for(realm)
        existing = {n for n, _, _ in await directory.list_realm_roles()}
        if name not in existing:
            raise RoleNotFoundError(name)
        await directory.delete_realm_role(name)
        self._audit.record(
            actor_sub=actor_sub,
            action="role.delete",
            target=name,
            realm=realm,
            detail="",
        )

    async def role_members(self, *, realm: str, name: str) -> list[UserRecord]:
        """Utilisateurs portant un rôle realm (pour le détail et le garde-fou de suppression).

        Lève `DirectoryUnavailableError` si l'annuaire du realm n'est pas administrable
        (le routeur le traduit alors en réponse « indisponible », sans erreur dure).
        """
        directory = self._directory_for(realm)
        return await directory.members_of_role(name)

    # Alias de compat (realm corp) — conservés pour les appelants historiques.
    async def create_corp_role(
        self, *, actor_sub: str, name: str, description: str | None = None
    ) -> None:
        await self.create_role(
            actor_sub=actor_sub, realm=CORP_REALM, name=name, description=description
        )

    async def update_corp_role(
        self,
        *,
        actor_sub: str,
        name: str,
        description: str | None = None,
        permissions: list[str] | None = None,
    ) -> None:
        await self.update_role(
            actor_sub=actor_sub,
            realm=CORP_REALM,
            name=name,
            description=description,
            permissions=permissions,
        )

    async def delete_corp_role(self, *, actor_sub: str, name: str) -> None:
        await self.delete_role(actor_sub=actor_sub, realm=CORP_REALM, name=name)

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
