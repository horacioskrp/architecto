"""Endpoint d'identité **corp** : expose les permissions effectives au client.

Le client Electron appelle `GET /api/v1/me` après connexion pour connaître ses
permissions (`app:use`, `chat:use`, `knowledge:read`, `memory:read`) et masquer
les fonctionnalités non autorisées. L'accès à l'endpoint lui-même exige déjà
`app:use` (via `require_corp_user`), donc atteindre l'app implique cet accès.
"""

from fastapi import APIRouter, Depends

from architecto.features.identity.dependencies import effective_permissions, require_corp_user
from architecto.features.identity.ports import CurrentUser
from architecto.features.identity.schemas import Me

router = APIRouter(tags=["identity"])


@router.get("/me", response_model=Me)
async def me(user: CurrentUser = Depends(require_corp_user)) -> Me:  # noqa: B008
    """Identité corp courante : rôles + permissions effectives."""
    return Me(
        sub=user.sub,
        realm=user.realm,
        roles=sorted(user.roles),
        permissions=sorted(effective_permissions(user)),
    )
