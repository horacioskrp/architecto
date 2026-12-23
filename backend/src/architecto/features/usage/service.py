from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from architecto.features.usage.ports import UsageRecord, UsageRepository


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
