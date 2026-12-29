from fastapi import APIRouter, Depends, HTTPException, Query

from architecto.features.identity import CurrentUser, effective_permissions, require_permission
from architecto.features.management.keycloak_admin import UserDirectoryError
from architecto.features.management.ports import OrgRecord
from architecto.features.management.roles_catalog import (
    ALL_PERMISSIONS,
    CORP_REALM,
    MANAGER_REALM,
    SOURCE_KEYCLOAK,
    RealmRolesView,
    catalog_for_realm,
    permissions_from_keys,
)
from architecto.features.management.schemas import (
    AuditList,
    AuditOut,
    GrantIn,
    GrantOut,
    GrantsList,
    MeOut,
    OrgEditIn,
    OrgIn,
    OrgOut,
    OrgsList,
    PermissionOut,
    RealmRolesOut,
    ResourceOut,
    RoleCreateIn,
    RoleMembersOut,
    RoleOut,
    RolesByRealm,
    RoleUpdateIn,
    UserEnabledIn,
    UserInviteIn,
    UserOut,
    UserRoleIn,
    UsersList,
)
from architecto.features.management.service import (
    DirectoryUnavailableError,
    GrantNotFoundError,
    ManagementService,
    OrganizationActiveError,
    OrganizationExistsError,
    OrganizationNotFoundError,
    RoleExistsError,
    RoleInvalidPermissionError,
    RoleLockoutError,
    RoleNotFoundError,
    RoleProtectedError,
    get_management_service,
)


def _org_out(org: OrgRecord) -> OrgOut:
    return OrgOut(
        id=org.id,
        slug=org.slug,
        name=org.name,
        description=org.description,
        enabled=org.enabled,
        color=org.color,
    )


def _directory_error(exc: Exception) -> HTTPException:
    """Traduit un échec d'annuaire en HTTP (détail confiné au serveur)."""
    if isinstance(exc, DirectoryUnavailableError):
        return HTTPException(status_code=503, detail="Annuaire indisponible")
    return HTTPException(status_code=502, detail="Erreur de l'annuaire d'identité")


def _realm_roles_out(group: RealmRolesView) -> RealmRolesOut:
    return RealmRolesOut(
        realm=group.realm,
        label=group.label,
        managed=group.managed,
        roles=[
            RoleOut(
                realm=r.realm,
                name=r.name,
                description=r.description,
                permissions=[PermissionOut(key=p.key, label=p.label) for p in r.permissions],
                source=r.source,
                editable=r.editable,
                permissions_editable=r.permissions_editable,
            )
            for r in group.roles
        ],
    )

def _validated_realm(realm: str) -> str:
    """Garantit un realm administrable connu (corp ou manager)."""
    if realm not in (CORP_REALM, MANAGER_REALM):
        raise HTTPException(status_code=422, detail="Realm inconnu")
    return realm


router = APIRouter(prefix="/management", tags=["management"])


@router.get("/orgs", response_model=OrgsList)
async def list_orgs(
    _user: CurrentUser = Depends(require_permission("teams:view")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> OrgsList:
    """Liste les organisations (les plus récentes d'abord)."""
    return OrgsList(organizations=[_org_out(o) for o in service.list_orgs()])


@router.post("/orgs", response_model=OrgOut, status_code=201)
async def create_org(
    payload: OrgIn,
    user: CurrentUser = Depends(require_permission("teams:create")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> OrgOut:
    """Crée une organisation (cloisonnement multi-tenant)."""
    try:
        org = service.create_org(
            actor_sub=user.sub,
            slug=payload.slug,
            name=payload.name,
            description=payload.description,
            color=payload.color,
        )
    except OrganizationExistsError as exc:
        raise HTTPException(status_code=409, detail="Organisation déjà existante") from exc
    return _org_out(org)


@router.patch("/orgs/{slug}", response_model=OrgOut)
async def update_org(
    slug: str,
    payload: OrgEditIn,
    user: CurrentUser = Depends(require_permission("teams:update")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> OrgOut:
    """Édite une team (nom, description et/ou état actif)."""
    try:
        org = service.update_org(
            actor_sub=user.sub,
            slug=slug,
            name=payload.name,
            description=payload.description,
            enabled=payload.enabled,
            color=payload.color,
        )
    except OrganizationNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Organisation inconnue") from exc
    return _org_out(org)


@router.delete("/orgs/{slug}", status_code=204)
async def delete_org(
    slug: str,
    user: CurrentUser = Depends(require_permission("teams:delete")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Supprime une team désactivée et ses rattachements (action destructive)."""
    try:
        service.delete_org(actor_sub=user.sub, slug=slug)
    except OrganizationNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Organisation inconnue") from exc
    except OrganizationActiveError as exc:
        raise HTTPException(
            status_code=409, detail="Désactivez la team avant de la supprimer"
        ) from exc


@router.get("/orgs/{slug}/grants", response_model=GrantsList)
async def list_grants(
    slug: str,
    _user: CurrentUser = Depends(require_permission("teams:view")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> GrantsList:
    """Rattachements (utilisateurs → rôle) d'une organisation."""
    grants = service.list_grants(slug)
    return GrantsList(
        grants=[
            GrantOut(id=g.id, org_slug=g.org_slug, subject_sub=g.subject_sub, role=g.role)
            for g in grants
        ]
    )


@router.post("/grants", response_model=GrantOut, status_code=201)
async def grant_access(
    payload: GrantIn,
    user: CurrentUser = Depends(require_permission("teams:update")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> GrantOut:
    """Rattache un utilisateur (sub Keycloak) à une organisation avec un rôle."""
    try:
        grant = service.grant_access(
            actor_sub=user.sub,
            org_slug=payload.org_slug,
            subject_sub=payload.subject_sub,
            role=payload.role,
        )
    except OrganizationNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Organisation inconnue") from exc
    return GrantOut(
        id=grant.id, org_slug=grant.org_slug, subject_sub=grant.subject_sub, role=grant.role
    )


@router.delete("/grants/{grant_id}", status_code=204)
async def revoke_grant(
    grant_id: str,
    user: CurrentUser = Depends(require_permission("teams:update")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Détache un utilisateur d'une team (supprime le rattachement)."""
    try:
        service.revoke_access(actor_sub=user.sub, grant_id=grant_id)
    except GrantNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Rattachement inconnu") from exc


@router.get("/users", response_model=UsersList)
async def list_users(
    max_results: int = Query(default=100, ge=1, le=500, alias="max"),
    _user: CurrentUser = Depends(require_permission("users:view")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> UsersList:
    """Liste les utilisateurs du realm corp (via l'Admin API Keycloak)."""
    try:
        users = await service.list_users(max_results)
    except (DirectoryUnavailableError, UserDirectoryError) as exc:
        raise _directory_error(exc) from exc
    return UsersList(
        users=[
            UserOut(
                id=u.id,
                username=u.username,
                email=u.email,
                enabled=u.enabled,
                roles=u.roles,
                created_at=u.created_at,
            )
            for u in users
        ]
    )


@router.post("/users", response_model=UserOut, status_code=201)
async def invite_user(
    payload: UserInviteIn,
    user: CurrentUser = Depends(require_permission("users:invite")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> UserOut:
    """Crée (invite) un utilisateur corp."""
    try:
        created = await service.invite_user(
            actor_sub=user.sub, username=payload.username, email=payload.email
        )
    except (DirectoryUnavailableError, UserDirectoryError) as exc:
        raise _directory_error(exc) from exc
    return UserOut(
        id=created.id, username=created.username, email=created.email, enabled=created.enabled
    )


@router.patch("/users/{user_id}", status_code=204)
async def set_user_enabled(
    user_id: str,
    payload: UserEnabledIn,
    user: CurrentUser = Depends(require_permission("users:update")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Active ou désactive un utilisateur corp."""
    try:
        await service.set_user_enabled(
            actor_sub=user.sub, user_id=user_id, enabled=payload.enabled
        )
    except (DirectoryUnavailableError, UserDirectoryError) as exc:
        raise _directory_error(exc) from exc


@router.post("/users/{user_id}/roles", status_code=204)
async def assign_user_role(
    user_id: str,
    payload: UserRoleIn,
    user: CurrentUser = Depends(require_permission("users:assign_role")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Attribue un rôle realm à un utilisateur corp (ex. `copilot-user`)."""
    try:
        await service.assign_role(actor_sub=user.sub, user_id=user_id, role=payload.role)
    except (DirectoryUnavailableError, UserDirectoryError) as exc:
        raise _directory_error(exc) from exc


@router.get("/roles", response_model=RolesByRealm)
async def list_roles(
    _user: CurrentUser = Depends(require_permission("roles:view")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> RolesByRealm:
    """Rôles & permissions, groupés par realm, avec le catalogue par ressource."""
    groups = await service.list_roles()
    resources = [
        ResourceOut(
            key=r.key,
            label=r.label,
            realm=r.realm,
            actions=[PermissionOut(key=p.key, label=p.label) for p in r.actions],
        )
        for realm in (MANAGER_REALM, CORP_REALM)
        for r in catalog_for_realm(realm)
    ]
    return RolesByRealm(
        realms=[_realm_roles_out(g) for g in groups],
        catalog=[PermissionOut(key=p.key, label=p.label) for p in ALL_PERMISSIONS],
        resources=resources,
    )


@router.get("/me", response_model=MeOut)
async def me(
    user: CurrentUser = Depends(require_permission()),  # noqa: B008
) -> MeOut:
    """Identité courante : rôles + permissions effectives (pour le gating du front)."""
    return MeOut(
        sub=user.sub,
        realm=user.realm,
        roles=sorted(user.roles),
        permissions=sorted(effective_permissions(user)),
    )


@router.post("/roles", response_model=RoleOut, status_code=201)
async def create_role(
    payload: RoleCreateIn,
    user: CurrentUser = Depends(require_permission("roles:create")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> RoleOut:
    """Crée un rôle personnalisé dans un realm administrable (corp ou manager)."""
    realm = _validated_realm(payload.realm)
    try:
        await service.create_role(
            actor_sub=user.sub,
            realm=realm,
            name=payload.name,
            description=payload.description,
            permissions=payload.permissions,
        )
    except RoleExistsError as exc:
        raise HTTPException(status_code=409, detail="Rôle déjà existant") from exc
    except RoleInvalidPermissionError as exc:
        raise HTTPException(status_code=422, detail=f"Permission inconnue : {exc}") from exc
    except (DirectoryUnavailableError, UserDirectoryError) as exc:
        raise _directory_error(exc) from exc
    return RoleOut(
        realm=realm,
        name=payload.name,
        description=payload.description or "Rôle personnalisé (Keycloak).",
        permissions=[
            PermissionOut(key=p.key, label=p.label)
            for p in permissions_from_keys(payload.permissions or [])
        ],
        source=SOURCE_KEYCLOAK,
        editable=True,
        permissions_editable=True,
    )


@router.put("/roles/{name}", status_code=204)
async def update_role(
    name: str,
    payload: RoleUpdateIn,
    user: CurrentUser = Depends(require_permission("roles:update")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Édite un rôle (corp ou manager).

    Rôle personnalisé : nom, description et permissions. Rôle builtin : permissions
    uniquement (nom/description = catalogue), avec garde-fou anti-verrouillage.
    """
    realm = _validated_realm(payload.realm)
    try:
        await service.update_role(
            actor_sub=user.sub,
            realm=realm,
            name=name,
            new_name=payload.new_name,
            description=payload.description,
            permissions=payload.permissions,
        )
    except RoleExistsError as exc:
        raise HTTPException(status_code=409, detail="Un rôle porte déjà ce nom") from exc
    except RoleLockoutError as exc:
        raise HTTPException(
            status_code=422,
            detail="« platform-admin » doit conserver la permission roles:update.",
        ) from exc
    except RoleProtectedError as exc:
        raise HTTPException(
            status_code=409, detail="Rôle intégré : seules les permissions sont modifiables"
        ) from exc
    except RoleNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Rôle inconnu") from exc
    except RoleInvalidPermissionError as exc:
        raise HTTPException(status_code=422, detail=f"Permission inconnue : {exc}") from exc
    except (DirectoryUnavailableError, UserDirectoryError) as exc:
        raise _directory_error(exc) from exc


@router.delete("/roles/{name}", status_code=204)
async def delete_role(
    name: str,
    realm: str = Query(default=CORP_REALM),
    user: CurrentUser = Depends(require_permission("roles:delete")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Supprime un rôle **personnalisé** (corp ou manager) ; jamais un rôle builtin."""
    realm = _validated_realm(realm)
    try:
        await service.delete_role(actor_sub=user.sub, realm=realm, name=name)
    except RoleProtectedError as exc:
        raise HTTPException(status_code=409, detail="Rôle intégré non supprimable") from exc
    except RoleNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Rôle inconnu") from exc
    except (DirectoryUnavailableError, UserDirectoryError) as exc:
        raise _directory_error(exc) from exc


@router.get("/roles/{name}/members", response_model=RoleMembersOut)
async def role_members(
    name: str,
    realm: str = Query(default=CORP_REALM),
    _user: CurrentUser = Depends(require_permission("roles:view")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> RoleMembersOut:
    """Utilisateurs portant un rôle (compteur + détail, pour le garde-fou de suppression).

    Si l'annuaire du realm n'est pas administrable (pas de service-account), renvoie
    `available=false` avec un compteur à 0 au lieu d'une erreur.
    """
    realm = _validated_realm(realm)
    try:
        members = await service.role_members(realm=realm, name=name)
    except (DirectoryUnavailableError, UserDirectoryError):
        return RoleMembersOut(realm=realm, name=name, available=False, count=0, users=[])
    return RoleMembersOut(
        realm=realm,
        name=name,
        available=True,
        count=len(members),
        users=[
            UserOut(id=u.id, username=u.username, email=u.email, enabled=u.enabled) for u in members
        ],
    )


@router.get("/audit", response_model=AuditList)
async def list_audit(
    limit: int = Query(default=100, ge=1, le=500),
    _user: CurrentUser = Depends(require_permission("audit:view")),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> AuditList:
    """Journal d'audit append-only (les évènements les plus récents d'abord)."""
    return AuditList(
        events=[
            AuditOut(
                id=e.id,
                actor_sub=e.actor_sub,
                action=e.action,
                target=e.target,
                realm=e.realm,
                detail=e.detail,
                created_at=e.created_at,
            )
            for e in service.list_audit(limit)
        ]
    )
