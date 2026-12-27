from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from architecto.core.db import Base


class TokenUsage(Base):
    """Consommation de tokens d'un **appel LLM**, imputée à un utilisateur corp.

    Une ligne par appel au modèle (triage, agent, boucle d'outils…). Cloisonnée
    par `org_id` (multi-tenant) et imputée par `user_sub` (= sub Keycloak de
    l'utilisateur, identique à l'`id` de l'annuaire). Append-only : jamais mise à
    jour ni supprimée.
    """

    __tablename__ = "token_usage"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_sub: Mapped[str] = mapped_column(String(255), index=True)
    org_id: Mapped[str] = mapped_column(String(255), index=True)
    thread_id: Mapped[str] = mapped_column(String(255), default="")
    model: Mapped[str] = mapped_column(String(128), default="")
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    total_tokens: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )


class UsageQuota(Base):
    """Plafond mensuel de tokens d'un **sujet** (un utilisateur ou une team).

    `subject_type` ∈ {`user`, `team`} et `subject_id` est le `user_sub` (sub
    Keycloak) ou l'`org_id` (scope tenant), selon le type. `limit_tokens` est le
    plafond mensuel. **Convention : illimité = absence de ligne** — fixer un quota
    insère/met à jour une ligne, repasser en illimité la supprime. Unique par
    `(subject_type, subject_id)`.
    """

    __tablename__ = "usage_quota"
    __table_args__ = (UniqueConstraint("subject_type", "subject_id", name="uq_usage_quota_subject"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    subject_type: Mapped[str] = mapped_column(String(16), index=True)
    subject_id: Mapped[str] = mapped_column(String(255), index=True)
    limit_tokens: Mapped[int] = mapped_column(BigInteger)
    updated_by: Mapped[str] = mapped_column(String(255), default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
