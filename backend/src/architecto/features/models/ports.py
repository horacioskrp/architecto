from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class ModelRecord:
    """Override d'administration d'un modèle, tel que renvoyé par le store."""

    provider: str
    model_id: str
    label: str | None
    enabled: bool
    is_default: bool
    custom: bool


class ModelConfigRepository(Protocol):
    """Persistance des overrides de modèles (activation, défaut, customs)."""

    def list(self) -> list[ModelRecord]:
        """Tous les overrides définis (tous providers confondus)."""
        ...

    def upsert(
        self,
        provider: str,
        model_id: str,
        *,
        enabled: bool | None = None,
        label: str | None = None,
        custom: bool | None = None,
        actor_sub: str = "",
    ) -> None:
        """Crée ou met à jour un override (champs à `None` = inchangés)."""
        ...

    def delete(self, provider: str, model_id: str) -> None:
        """Supprime un override (ex. retrait d'un modèle custom). No-op si absent."""
        ...

    def set_default(self, provider: str, model_id: str, actor_sub: str) -> None:
        """Désigne l'unique modèle par défaut global (retire le drapeau des autres)."""
        ...

    def clear(self) -> None: ...


class AuditSink(Protocol):
    """Port d'écriture d'audit minimal (sous-ensemble de `AuditStore`).

    Permet au service de journaliser les changements de catalogue sans dépendre de
    la feature `management` ; l'implémentation concrète (SQL) est injectée au
    composition root.
    """

    def record(
        self, *, actor_sub: str, action: str, target: str, realm: str, detail: str
    ) -> None: ...
