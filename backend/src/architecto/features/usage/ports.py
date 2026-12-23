from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


@dataclass(frozen=True)
class UsageEvent:
    """Consommation d'un **appel LLM** à enregistrer (écriture).

    Émis par la couche `agent` (qui connaît l'utilisateur et le thread) et
    transmis à un `UsageRecorder` injecté au composition root. Un appel LLM =
    une ligne de `token_usage`.
    """

    user_sub: str
    org_id: str
    thread_id: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    model: str


@dataclass(frozen=True)
class UsageRecord:
    """Ligne d'usage telle que renvoyée par le store (horodatage inclus)."""

    id: str
    user_sub: str
    org_id: str
    thread_id: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    model: str
    created_at: datetime


class UsageRecorder(Protocol):
    """Port d'**écriture** de l'usage (consommé par la couche `agent`).

    Volontairement étroit : l'agent n'a besoin que d'enregistrer. L'implémentation
    concrète (SQL) est injectée au composition root (`main.py`).
    """

    def record(self, event: UsageEvent) -> None: ...


class UsageRepository(UsageRecorder, Protocol):
    """Persistance de l'usage de tokens (écriture + lecture par utilisateur)."""

    def list_for_user(self, user_sub: str) -> list[UsageRecord]:
        """Lignes d'usage d'un utilisateur (les plus récentes d'abord)."""
        ...

    def list_since(self, since: datetime | None) -> list[UsageRecord]:
        """Lignes d'usage de toute la plateforme depuis `since` (inclus).

        `since=None` renvoie tout l'historique. Les plus récentes d'abord.
        """
        ...

    def clear(self) -> None: ...
