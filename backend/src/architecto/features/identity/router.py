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
from architecto.features.usage.schemas import UsageBucketOut, UserUsageOut
from architecto.features.usage.service import UsageService, get_usage_service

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


@router.get("/me/usage", response_model=UserUsageOut)
async def my_usage(
    user: CurrentUser = Depends(require_corp_user),  # noqa: B008
    service: UsageService = Depends(get_usage_service),  # noqa: B008
) -> UserUsageOut:
    """Consommation de tokens LLM de l'utilisateur corp **courant** (self-service).

    Même agrégation que la vue d'administration par utilisateur, mais imputée au
    `sub` du porteur du token — chacun ne voit que sa propre consommation.
    """
    summary = service.user_usage(user.sub)
    return UserUsageOut(
        user_id=summary.user_id,
        prompt_tokens=summary.prompt_tokens,
        completion_tokens=summary.completion_tokens,
        total_tokens=summary.total_tokens,
        calls=summary.calls,
        by_day=[UsageBucketOut(**b.__dict__) for b in summary.by_day],
        by_model=[UsageBucketOut(**b.__dict__) for b in summary.by_model],
    )
