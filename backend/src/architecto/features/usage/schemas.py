from typing import Literal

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


class SubjectUsageOut(BaseModel):
    """Consommation mensuelle d'un sujet (membre ou team) + son plafond.

    `limit_tokens=null` = illimité. `subject_id` = `user_sub` (membre) ou `org_id`
    (team).
    """

    subject_id: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    calls: int = 0
    limit_tokens: int | None = None


class MembersUsageOut(BaseModel):
    """Consommation mensuelle par membre (triée desc)."""

    period: str = "month"
    members: list[SubjectUsageOut] = Field(default_factory=list)


class TeamsUsageOut(BaseModel):
    """Consommation mensuelle par team (triée desc)."""

    period: str = "month"
    teams: list[SubjectUsageOut] = Field(default_factory=list)


class QuotaIn(BaseModel):
    """Écriture d'un plafond mensuel. `limit_tokens=null` = illimité (retrait)."""

    subject_type: Literal["user", "team"]
    subject_id: str = Field(min_length=1)
    limit_tokens: int | None = Field(default=None, ge=0)
