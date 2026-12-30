from pydantic import BaseModel, Field


class ModelItemOut(BaseModel):
    """Un modèle dans la vue d'administration (flags d'override)."""

    provider: str
    model_id: str
    label: str
    enabled: bool
    is_default: bool
    custom: bool
    free: bool
    vision: bool = False


class ProviderGroupOut(BaseModel):
    """Groupe de modèles d'un provider, avec son état de configuration (clé API)."""

    provider: str
    label: str
    configured: bool
    models: list[ModelItemOut] = Field(default_factory=list)


class AdminModelsOut(BaseModel):
    """Catalogue complet pour la console : providers + clé du défaut effectif."""

    providers: list[ProviderGroupOut] = Field(default_factory=list)
    default: str | None = None


class EnabledModelOut(BaseModel):
    """Un modèle activé proposé à l'utilisateur (sélecteur de l'app)."""

    provider: str
    model_id: str
    label: str
    free: bool = False
    is_default: bool = False
    vision: bool = False


class EnabledModelsOut(BaseModel):
    """Modèles activés + clé du défaut effectif (`"provider:model_id"`)."""

    models: list[EnabledModelOut] = Field(default_factory=list)
    default: str | None = None


class ModelToggleIn(BaseModel):
    """Activation / désactivation d'un modèle."""

    provider: str = Field(min_length=1)
    model_id: str = Field(min_length=1)
    enabled: bool


class CustomModelIn(BaseModel):
    """Ajout d'un modèle custom (ID libre) à un provider configuré."""

    provider: str = Field(min_length=1)
    model_id: str = Field(min_length=1)
    label: str | None = None


class DefaultModelIn(BaseModel):
    """Désignation du modèle par défaut global."""

    provider: str = Field(min_length=1)
    model_id: str = Field(min_length=1)
