from __future__ import annotations

from datetime import datetime

from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

from architecto.core.config import settings
from architecto.features.usage.models import TokenUsage
from architecto.features.usage.ports import UsageEvent, UsageRecord


class SqlUsageRepository:
    """Store SQL de l'usage de tokens (moteur SQLAlchemy synchrone).

    Même patron que les stores de `management` : moteur synchrone sur
    `settings.db.url` (driver psycopg v3, compatible sync et async).
    """

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def record(self, event: UsageEvent) -> None:
        with Session(self._engine) as session:
            session.add(
                TokenUsage(
                    user_sub=event.user_sub,
                    org_id=event.org_id,
                    thread_id=event.thread_id,
                    model=event.model,
                    prompt_tokens=event.prompt_tokens,
                    completion_tokens=event.completion_tokens,
                    total_tokens=event.total_tokens,
                )
            )
            session.commit()

    def list_for_user(self, user_sub: str) -> list[UsageRecord]:
        with Session(self._engine) as session:
            rows = session.scalars(
                select(TokenUsage)
                .where(TokenUsage.user_sub == user_sub)
                .order_by(TokenUsage.created_at.desc(), TokenUsage.id.desc())
            ).all()
            return [
                UsageRecord(
                    id=str(r.id),
                    user_sub=r.user_sub,
                    org_id=r.org_id,
                    thread_id=r.thread_id,
                    prompt_tokens=r.prompt_tokens,
                    completion_tokens=r.completion_tokens,
                    total_tokens=r.total_tokens,
                    model=r.model,
                    created_at=r.created_at,
                )
                for r in rows
            ]

    def list_since(self, since: datetime | None) -> list[UsageRecord]:
        with Session(self._engine) as session:
            stmt = select(TokenUsage).order_by(
                TokenUsage.created_at.desc(), TokenUsage.id.desc()
            )
            if since is not None:
                stmt = stmt.where(TokenUsage.created_at >= since)
            rows = session.scalars(stmt).all()
            return [
                UsageRecord(
                    id=str(r.id),
                    user_sub=r.user_sub,
                    org_id=r.org_id,
                    thread_id=r.thread_id,
                    prompt_tokens=r.prompt_tokens,
                    completion_tokens=r.completion_tokens,
                    total_tokens=r.total_tokens,
                    model=r.model,
                    created_at=r.created_at,
                )
                for r in rows
            ]

    def clear(self) -> None:
        with Session(self._engine) as session:
            session.execute(delete(TokenUsage))
            session.commit()
