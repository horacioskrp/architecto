from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, String, func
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
