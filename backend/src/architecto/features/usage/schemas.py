from pydantic import BaseModel, Field


class UsageBucketOut(BaseModel):
    """Agrégat d'usage pour une clé (date ISO `YYYY-MM-DD`, ou nom de modèle)."""

    key: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    calls: int


class UserUsageOut(BaseModel):
    """Synthèse de consommation de tokens d'un utilisateur corp."""

    user_id: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    calls: int = 0
    by_day: list[UsageBucketOut] = Field(default_factory=list)
    by_model: list[UsageBucketOut] = Field(default_factory=list)


class UserUsageTotalOut(BaseModel):
    """Total d'usage d'un utilisateur dans le classement « top consommateurs »."""

    user_id: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    calls: int


class PlatformUsageOut(BaseModel):
    """Synthèse de consommation de la plateforme sur une période.

    `period` : période résolue (`day`/`week`/`month`). `granularity` : maille de
    la série temporelle `by_time` (`hour` le jour, `day` sinon).
    """

    period: str
    granularity: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    calls: int = 0
    by_time: list[UsageBucketOut] = Field(default_factory=list)
    by_model: list[UsageBucketOut] = Field(default_factory=list)
    top_users: list[UserUsageTotalOut] = Field(default_factory=list)
