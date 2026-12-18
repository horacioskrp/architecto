from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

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


class IngestionJob(Base):
    """Tâche d'ingestion asynchrone (exécutée par le worker arq).

    L'API crée le job `pending`, stocke les octets des fichiers (`IngestionJobFile`),
    enfile `run_ingestion(job_id)` et répond `202`. Le worker fait progresser le
    statut et renseigne les compteurs. `org_id` est déjà **résolu** (global→`__all__`
    ou slug de team) à la création, pour que le worker n'ait pas à le re-résoudre.
    """

    __tablename__ = "ingestion_jobs"

    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[str] = mapped_column(String(255), index=True)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    created_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    files: Mapped[int] = mapped_column(Integer, default=0)
    processed: Mapped[int] = mapped_column(Integer, default=0)
    skipped_unchanged: Mapped[int] = mapped_column(Integer, default=0)
    skipped_empty: Mapped[int] = mapped_column(Integer, default=0)
    chunks: Mapped[int] = mapped_column(Integer, default=0)
    rejected: Mapped[str] = mapped_column(Text, default="")  # noms rejetés, "\n"-séparés
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    staged_files: Mapped[list["IngestionJobFile"]] = relationship(
        back_populates="job", cascade="all, delete-orphan"
    )


class IngestionJobFile(Base):
    """Octets d'un fichier téléversé, en attente de traitement par le worker.

    Purgés dès que le job est terminé (le texte utile vit dans pgvector/Document).
    """

    __tablename__ = "ingestion_job_files"

    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[int] = mapped_column(
        ForeignKey("ingestion_jobs.id", ondelete="CASCADE"), index=True
    )
    filename: Mapped[str] = mapped_column(String(1024))
    content: Mapped[bytes] = mapped_column(LargeBinary)

    job: Mapped["IngestionJob"] = relationship(back_populates="staged_files")
