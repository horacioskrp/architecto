from fastapi import APIRouter, Depends, HTTPException, Query

from architecto.features.identity import CurrentUser, require_manager
from architecto.features.management.schemas import (
    AuditList,
    AuditOut,
    GrantIn,
    GrantOut,
    GrantsList,
    OrgIn,
    OrgOut,
    OrgsList,
)
from architecto.features.management.service import (
    ManagementService,
    OrganizationExistsError,
    OrganizationNotFoundError,
    get_management_service,
)

# Rôles autorisés : gestion (users/orgs) vs lecture du journal d'audit.
MANAGE_ROLES = ("user-manager", "platform-admin")
AUDIT_ROLES = ("auditor", "platform-admin")

router = APIRouter(prefix="/management", tags=["management"])


@router.get("/orgs", response_model=OrgsList)
async def list_orgs(
    _user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> OrgsList:
    """Liste les organisations (les plus récentes d'abord)."""
    return OrgsList(
        organizations=[OrgOut(id=o.id, slug=o.slug, name=o.name) for o in service.list_orgs()]
    )


@router.post("/orgs", response_model=OrgOut, status_code=201)
async def create_org(
    payload: OrgIn,
    user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> OrgOut:
    """Crée une organisation (cloisonnement multi-tenant)."""
    try:
        org = service.create_org(actor_sub=user.sub, slug=payload.slug, name=payload.name)
    except OrganizationExistsError as exc:
        raise HTTPException(status_code=409, detail="Organisation déjà existante") from exc
    return OrgOut(id=org.id, slug=org.slug, name=org.name)


@router.get("/orgs/{slug}/grants", response_model=GrantsList)
async def list_grants(
    slug: str,
    _user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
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
    user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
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


@router.get("/audit", response_model=AuditList)
async def list_audit(
    limit: int = Query(default=100, ge=1, le=500),
    _user: CurrentUser = Depends(require_manager(*AUDIT_ROLES)),  # noqa: B008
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
