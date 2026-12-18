from datetime import datetime

from sqlalchemy import DateTime, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from architecto.core.db import Base
from architecto.features.identity import DEFAULT_ORG


class Document(Base):
    """Registre d'une source ingérée dans la base de connaissances.

    Sert à l'audit et à l'idempotence (*delete-by-source*) : `content_hash` détecte
    l'inchangé, `chunk_count` permet de supprimer les anciens chunks avant réinsertion.
    Les chunks + embeddings eux-mêmes vivent dans pgvector (via langchain-postgres).
    Cloisonné par `org_id` : une source n'est unique qu'au sein d'une organisation.
    """

    __tablename__ = "documents"
    __table_args__ = (UniqueConstraint("org_id", "source", name="uq_document_org_source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[str] = mapped_column(String(255), default=DEFAULT_ORG, index=True)
    source: Mapped[str] = mapped_column(String(1024), index=True)
    title: Mapped[str] = mapped_column(String(255))
    content_hash: Mapped[str] = mapped_column(String(64))
    chunk_count: Mapped[int] = mapped_column(Integer, default=0)
    # Sujet (sub Keycloak) qui a (ré)ingéré la source. Nullable : sources
    # héritées (ingérées avant le suivi) ou via la CLI (pas d'utilisateur).
    ingested_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
