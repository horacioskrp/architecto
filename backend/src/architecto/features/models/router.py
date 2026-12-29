from fastapi import APIRouter, Depends, HTTPException

from architecto.features.identity import CurrentUser, require_corp_user, require_permission
from architecto.features.models.schemas import (
    AdminModelsOut,
    CustomModelIn,
    DefaultModelIn,
    EnabledModelOut,
    EnabledModelsOut,
    ModelItemOut,
    ModelToggleIn,
    ProviderGroupOut,
)
from architecto.features.models.service import (
    ModelCatalogService,
    ModelError,
    ModelExistsError,
    ModelNotFoundError,
    NotCustomError,
    ProviderNotConfiguredError,
    get_model_service,
)

# Administration du catalogue de modèles : vue console, gouvernée par les
# permissions `models:*`. Monté sous le même préfixe que `management`.
router = APIRouter(prefix="/management", tags=["models"])

# Codes HTTP des erreurs métier du service.
_STATUS: dict[type[ModelError], int] = {
    ProviderNotConfiguredError: 400,
    ModelNotFoundError: 404,
    ModelExistsError: 409,
    NotCustomError: 400,
}


def _raise(exc: ModelError) -> None:
    raise HTTPException(status_code=_STATUS.get(type(exc), 400), detail=str(exc))


@router.get("/models", response_model=AdminModelsOut)
async def list_models(
    _user: CurrentUser = Depends(require_permission("models:view")),  # noqa: B008
    service: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> AdminModelsOut:
    """Catalogue complet (par provider, configurés ou non) + modèle par défaut.

    Les providers sans clé API apparaissent `configured=false` (modèles non
    activables). `default` est la clé `"provider:model_id"` du défaut effectif.
    """
    cat = service.admin_list()
    return AdminModelsOut(
        default=cat.default,
        providers=[
            ProviderGroupOut(
                provider=g.provider,
                label=g.label,
                configured=g.configured,
                models=[ModelItemOut(**m.__dict__) for m in g.models],
            )
            for g in cat.providers
        ],
    )


@router.put("/models", status_code=204)
async def set_model_enabled(
    body: ModelToggleIn,
    user: CurrentUser = Depends(require_permission("models:manage")),  # noqa: B008
    service: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> None:
    """Active ou désactive un modèle (catalogue ou custom) pour les utilisateurs."""
    try:
        service.set_enabled(body.provider, body.model_id, body.enabled, user.sub)
    except ModelError as exc:
        _raise(exc)


@router.post("/models", status_code=204)
async def add_custom_model(
    body: CustomModelIn,
    user: CurrentUser = Depends(require_permission("models:manage")),  # noqa: B008
    service: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> None:
    """Ajoute un modèle custom (ID libre) à un provider configuré (activé d'emblée)."""
    try:
        service.add_custom(body.provider, body.model_id, body.label, user.sub)
    except ModelError as exc:
        _raise(exc)


@router.put("/models/default", status_code=204)
async def set_default_model(
    body: DefaultModelIn,
    user: CurrentUser = Depends(require_permission("models:manage")),  # noqa: B008
    service: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> None:
    """Désigne le modèle par défaut global (appliqué aux nouvelles conversations)."""
    try:
        service.set_default(body.provider, body.model_id, user.sub)
    except ModelError as exc:
        _raise(exc)


@router.delete("/models/{provider}/{model_id}", status_code=204)
async def remove_custom_model(
    provider: str,
    model_id: str,
    user: CurrentUser = Depends(require_permission("models:manage")),  # noqa: B008
    service: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> None:
    """Retire un modèle custom (les modèles du catalogue se désactivent seulement)."""
    try:
        service.remove_custom(provider, model_id, user.sub)
    except ModelError as exc:
        _raise(exc)


# --- Routeur corp (sélecteur de modèle de l'app Electron) ---------------------

corp_router = APIRouter(prefix="/models", tags=["models"])


@corp_router.get("", response_model=EnabledModelsOut)
async def enabled_models(
    _user: CurrentUser = Depends(require_corp_user),  # noqa: B008
    service: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> EnabledModelsOut:
    """Modèles **activés** proposés à l'utilisateur + clé du modèle par défaut.

    Alimente le sélecteur de modèle du composer (app Electron). `default` =
    `"provider:model_id"` du défaut effectif.
    """
    enabled = service.enabled_models()
    return EnabledModelsOut(
        default=enabled.default,
        models=[EnabledModelOut(**m.__dict__) for m in enabled.models],
    )
