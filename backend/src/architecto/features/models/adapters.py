from __future__ import annotations

from sqlalchemy import create_engine, delete, select, update
from sqlalchemy.orm import Session

from architecto.core.config import settings
from architecto.features.models.models import ModelConfig
from architecto.features.models.ports import ModelRecord


class SqlModelConfigRepository:
    """Store SQL des overrides de modèles (`model_config`).

    Même patron que les stores de `management`/`usage` : moteur SQLAlchemy
    synchrone sur `settings.db.url` (driver psycopg v3). Upsert portable
    (select → update/insert) pour rester agnostique du dialecte.
    """

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def list(self) -> list[ModelRecord]:
        with Session(self._engine) as session:
            rows = session.scalars(select(ModelConfig)).all()
            return [
                ModelRecord(
                    provider=r.provider,
                    model_id=r.model_id,
                    label=r.label,
                    enabled=r.enabled,
                    is_default=r.is_default,
                    custom=r.custom,
                )
                for r in rows
            ]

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
        with Session(self._engine) as session:
            row = session.scalar(
                select(ModelConfig).where(
                    ModelConfig.provider == provider,
                    ModelConfig.model_id == model_id,
                )
            )
            if row is None:
                row = ModelConfig(provider=provider, model_id=model_id)
                session.add(row)
            if enabled is not None:
                row.enabled = enabled
            if label is not None:
                row.label = label
            if custom is not None:
                row.custom = custom
            row.updated_by = actor_sub
            session.commit()

    def delete(self, provider: str, model_id: str) -> None:
        with Session(self._engine) as session:
            session.execute(
                delete(ModelConfig).where(
                    ModelConfig.provider == provider,
                    ModelConfig.model_id == model_id,
                )
            )
            session.commit()

    def set_default(self, provider: str, model_id: str, actor_sub: str) -> None:
        with Session(self._engine) as session:
            # Un seul défaut global : on retire le drapeau partout, puis on le pose
            # sur la cible (créée si absente, activée par cohérence).
            session.execute(
                update(ModelConfig).where(ModelConfig.is_default.is_(True)).values(is_default=False)
            )
            row = session.scalar(
                select(ModelConfig).where(
                    ModelConfig.provider == provider,
                    ModelConfig.model_id == model_id,
                )
            )
            if row is None:
                row = ModelConfig(provider=provider, model_id=model_id, enabled=True)
                session.add(row)
            row.is_default = True
            row.enabled = True
            row.updated_by = actor_sub
            session.commit()

    def clear(self) -> None:
        with Session(self._engine) as session:
            session.execute(delete(ModelConfig))
            session.commit()
