"""Registre des tâches d'ingestion asynchrone (table `ingestion_jobs`).

L'API crée un job + stage les octets des fichiers ; le worker lit les octets,
fait progresser le statut, puis le store purge les octets. Le `org_id` stocké
est déjà résolu (global→`__all__` ou slug).
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from architecto.core.config import settings
from architecto.features.knowledge.ingestion.ingestor import IngestSummary
from architecto.features.knowledge.models import IngestionJob, IngestionJobFile

# Statuts possibles d'un job.
PENDING = "pending"
RUNNING = "running"
SUCCEEDED = "succeeded"
FAILED = "failed"


@dataclass
class JobRecord:
    """Vue d'un job (sans les octets des fichiers)."""

    id: int
    org_id: str
    status: str
    created_by: str | None
    files: int
    processed: int
    skipped_unchanged: int
    skipped_empty: int
    chunks: int
    rejected: list[str]
    error: str | None
    created_at: str | None
    started_at: str | None
    finished_at: str | None


def _record(j: IngestionJob) -> JobRecord:
    return JobRecord(
        id=j.id,
        org_id=j.org_id,
        status=j.status,
        created_by=j.created_by,
        files=j.files,
        processed=j.processed,
        skipped_unchanged=j.skipped_unchanged,
        skipped_empty=j.skipped_empty,
        chunks=j.chunks,
        rejected=j.rejected.split("\n") if j.rejected else [],
        error=j.error,
        created_at=j.created_at.isoformat() if j.created_at else None,
        started_at=j.started_at.isoformat() if j.started_at else None,
        finished_at=j.finished_at.isoformat() if j.finished_at else None,
    )


class SqlIngestionJobStore:
    """Persistance des jobs d'ingestion + staging des fichiers téléversés."""

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def create(
        self,
        *,
        org_id: str,
        created_by: str | None,
        files: list[tuple[str, bytes]],
        rejected: list[str],
    ) -> int:
        """Crée un job `pending` avec ses fichiers stagés. Renvoie l'id."""
        with Session(self._engine) as session:
            job = IngestionJob(
                org_id=org_id,
                status=PENDING,
                created_by=created_by,
                files=len(files),
                rejected="\n".join(rejected),
                staged_files=[
                    IngestionJobFile(filename=name, content=data) for name, data in files
                ],
            )
            session.add(job)
            session.commit()
            return job.id

    def get(self, job_id: int) -> JobRecord | None:
        with Session(self._engine) as session:
            job = session.get(IngestionJob, job_id)
            return _record(job) if job is not None else None

    def list(self, *, org_id: str | None = None, limit: int = 50) -> list[JobRecord]:
        with Session(self._engine) as session:
            stmt = select(IngestionJob).order_by(IngestionJob.created_at.desc()).limit(limit)
            if org_id is not None:
                stmt = stmt.where(IngestionJob.org_id == org_id)
            return [_record(j) for j in session.scalars(stmt).all()]

    def staged_files(self, job_id: int) -> list[tuple[str, bytes]]:
        """Octets des fichiers d'un job (pour le worker)."""
        with Session(self._engine) as session:
            rows = session.scalars(
                select(IngestionJobFile).where(IngestionJobFile.job_id == job_id)
            ).all()
            return [(r.filename, bytes(r.content)) for r in rows]

    def mark_running(self, job_id: int) -> None:
        from sqlalchemy import func

        with Session(self._engine) as session:
            job = session.get(IngestionJob, job_id)
            if job is not None:
                job.status = RUNNING
                job.started_at = func.now()
                session.commit()

    def finish(
        self,
        job_id: int,
        *,
        status: str,
        summary: IngestSummary | None = None,
        rejected: list[str] | None = None,
        error: str | None = None,
    ) -> None:
        """Clôt un job (succeeded/failed), renseigne les compteurs, purge les octets."""
        from sqlalchemy import func

        with Session(self._engine) as session:
            job = session.get(IngestionJob, job_id)
            if job is None:
                return
            job.status = status
            job.finished_at = func.now()
            job.error = error
            if rejected is not None:
                job.rejected = "\n".join(rejected)
            if summary is not None:
                job.processed = summary.processed
                job.skipped_unchanged = summary.skipped_unchanged
                job.skipped_empty = summary.skipped_empty
                job.chunks = summary.chunks
            # Purge des octets stagés (le contenu utile vit dans pgvector/Document).
            for f in list(job.staged_files):
                session.delete(f)
            session.commit()

    def reclaim_stale(self) -> int:
        """Repasse en `failed` les jobs restés `running` (ex. crash). Renvoie le nombre."""
        from sqlalchemy import func

        with Session(self._engine) as session:
            stale = session.scalars(
                select(IngestionJob).where(IngestionJob.status.in_([PENDING, RUNNING]))
            ).all()
            for job in stale:
                job.status = FAILED
                job.error = "Interrompu (redémarrage du service)."
                job.finished_at = func.now()
                for f in list(job.staged_files):
                    session.delete(f)
            session.commit()
            return len(stale)
