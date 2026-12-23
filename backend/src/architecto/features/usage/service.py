from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from architecto.features.usage.ports import UsageRecord, UsageRepository

# Fenêtre glissante + granularité du graphe, par période.
_PERIODS: dict[str, tuple[timedelta, str]] = {
    "day": (timedelta(days=1), "hour"),
    "week": (timedelta(days=7), "day"),
    "month": (timedelta(days=30), "day"),
}
_DEFAULT_PERIOD = "week"
# Nombre d'utilisateurs renvoyés dans le classement « qui consomme le plus ».
_TOP_USERS = 10


@dataclass(frozen=True)
class UsageBucket:
    """Agrégat d'usage pour une clé (un jour ou un modèle)."""

    key: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    calls: int


@dataclass(frozen=True)
class UsageSummary:
    """Synthèse d'usage d'un utilisateur : total + découpage par jour et par modèle."""

    user_id: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    calls: int = 0
    by_day: list[UsageBucket] = field(default_factory=list)
    by_model: list[UsageBucket] = field(default_factory=list)


@dataclass(frozen=True)
class UserUsageTotal:
    """Total d'usage imputé à un utilisateur (pour le classement « top »)."""

    user_id: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    calls: int


@dataclass(frozen=True)
class PlatformUsageSummary:
    """Synthèse de consommation de toute la plateforme sur une période.

    `period` est la période résolue (`day`/`week`/`month`), `granularity` la maille
    du graphe temporel (`hour` le jour, `day` sinon).
    """

    period: str
    granularity: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    calls: int = 0
    by_time: list[UsageBucket] = field(default_factory=list)
    by_model: list[UsageBucket] = field(default_factory=list)
    top_users: list[UserUsageTotal] = field(default_factory=list)


class UsageService:
    """Agrège l'usage de tokens d'un utilisateur à partir du repository.

    L'agrégation est **pure** (en Python, à partir des lignes brutes) pour rester
    testable sans base : le volume par utilisateur reste modeste (un copilote,
    pas de la télémétrie massive).
    """

    def __init__(self, repository: UsageRepository) -> None:
        self._repo = repository

    def user_usage(self, user_id: str) -> UsageSummary:
        records = self._repo.list_for_user(user_id)
        if not records:
            return UsageSummary(user_id=user_id)

        prompt = sum(r.prompt_tokens for r in records)
        completion = sum(r.completion_tokens for r in records)
        total = sum(r.total_tokens for r in records)

        return UsageSummary(
            user_id=user_id,
            prompt_tokens=prompt,
            completion_tokens=completion,
            total_tokens=total,
            calls=len(records),
            by_day=_bucket(records, lambda r: r.created_at.date().isoformat()),
            by_model=_bucket(records, lambda r: r.model or "inconnu"),
        )

    def platform_usage(self, period: str) -> PlatformUsageSummary:
        """Consommation de toute la plateforme sur la période demandée.

        `period` ∈ {`day`, `week`, `month`} (toute autre valeur → `week`). Renvoie
        les totaux, la série temporelle (par heure le jour, par jour sinon), le
        découpage par modèle et le classement des plus gros consommateurs.
        """
        resolved = period if period in _PERIODS else _DEFAULT_PERIOD
        window, granularity = _PERIODS[resolved]
        since = datetime.now(UTC) - window
        records = self._repo.list_since(since)
        if not records:
            return PlatformUsageSummary(period=resolved, granularity=granularity)

        def time_key(r: UsageRecord) -> str:
            stamp = r.created_at.astimezone(UTC)
            return stamp.strftime("%Y-%m-%dT%H:00") if granularity == "hour" else stamp.date().isoformat()


        by_user = _bucket(records, lambda r: r.user_sub)
        top_users = [
            UserUsageTotal(
                user_id=b.key,
                prompt_tokens=b.prompt_tokens,
                completion_tokens=b.completion_tokens,
                total_tokens=b.total_tokens,
                calls=b.calls,
            )
            for b in sorted(by_user, key=lambda b: b.total_tokens, reverse=True)[:_TOP_USERS]
        ]

        return PlatformUsageSummary(
            period=resolved,
            granularity=granularity,
            prompt_tokens=sum(r.prompt_tokens for r in records),
            completion_tokens=sum(r.completion_tokens for r in records),
            total_tokens=sum(r.total_tokens for r in records),
            calls=len(records),
            by_time=_bucket(records, time_key),
            by_model=_bucket(records, lambda r: r.model or "inconnu"),
            top_users=top_users,
        )


def _bucket(records: list[UsageRecord], key) -> list[UsageBucket]:
    """Regroupe les lignes par `key(record)` et somme les compteurs (clé triée)."""
    acc: dict[str, dict[str, int]] = defaultdict(
        lambda: {"prompt": 0, "completion": 0, "total": 0, "calls": 0}
    )
    for record in records:
        slot = acc[key(record)]
        slot["prompt"] += record.prompt_tokens
        slot["completion"] += record.completion_tokens
        slot["total"] += record.total_tokens
        slot["calls"] += 1
    return [
        UsageBucket(
            key=k,
            prompt_tokens=v["prompt"],
            completion_tokens=v["completion"],
            total_tokens=v["total"],
            calls=v["calls"],
        )
        for k, v in sorted(acc.items())
    ]


def get_usage_service() -> UsageService:
    """Dépendance FastAPI — surchargée au composition root (`main.py`).

    Lève si aucun service n'est injecté (pas de repli silencieux), comme les
    autres ports du projet.
    """
    raise RuntimeError(
        "UsageService non injecté : définir app.dependency_overrides[get_usage_service]"
    )
