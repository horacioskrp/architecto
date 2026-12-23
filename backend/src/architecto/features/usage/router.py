from fastapi import APIRouter, Depends, Query

from architecto.features.identity import CurrentUser, require_permission
from architecto.features.usage.schemas import (
    PlatformUsageOut,
    UsageBucketOut,
    UserUsageOut,
    UserUsageTotalOut,
)
from architecto.features.usage.service import UsageService, get_usage_service

# Monté sous le même préfixe que `management` : la consommation est une vue
# d'administration, gouvernée par la même permission de lecture des utilisateurs.
router = APIRouter(prefix="/management", tags=["usage"])


@router.get("/users/{user_id}/usage", response_model=UserUsageOut)
async def user_usage(
    user_id: str,
    _user: CurrentUser = Depends(require_permission("users:view")),  # noqa: B008
    service: UsageService = Depends(get_usage_service),  # noqa: B008
) -> UserUsageOut:
    """Consommation de tokens LLM d'un utilisateur corp (total + par jour + par modèle).

    `user_id` est l'identifiant de l'annuaire (= `sub` Keycloak), tel qu'imputé à
    chaque appel LLM. Renvoie des totaux à zéro si l'utilisateur n'a rien consommé.
    """
    summary = service.user_usage(user_id)
    return UserUsageOut(
        user_id=summary.user_id,
        prompt_tokens=summary.prompt_tokens,
        completion_tokens=summary.completion_tokens,
        total_tokens=summary.total_tokens,
        calls=summary.calls,
        by_day=[UsageBucketOut(**b.__dict__) for b in summary.by_day],
        by_model=[UsageBucketOut(**b.__dict__) for b in summary.by_model],
    )


@router.get("/usage", response_model=PlatformUsageOut)
async def platform_usage(
    period: str = Query("week", pattern="^(day|week|month)$"),
    _user: CurrentUser = Depends(require_permission("users:view")),  # noqa: B008
    service: UsageService = Depends(get_usage_service),  # noqa: B008
) -> PlatformUsageOut:
    """Consommation de tokens de toute la plateforme sur une période.

    `period` : `day` (24 h, par heure), `week` (7 j, par jour) ou `month` (30 j,
    par jour). Renvoie les totaux, la série temporelle, le découpage par modèle et
    le classement des plus gros consommateurs (`top_users`).
    """
    summary = service.platform_usage(period)
    return PlatformUsageOut(
        period=summary.period,
        granularity=summary.granularity,
        prompt_tokens=summary.prompt_tokens,
        completion_tokens=summary.completion_tokens,
        total_tokens=summary.total_tokens,
        calls=summary.calls,
        by_time=[UsageBucketOut(**b.__dict__) for b in summary.by_time],
        by_model=[UsageBucketOut(**b.__dict__) for b in summary.by_model],
        top_users=[UserUsageTotalOut(**u.__dict__) for u in summary.top_users],
    )
