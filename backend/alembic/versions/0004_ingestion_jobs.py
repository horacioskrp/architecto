"""ingestion_jobs + ingestion_job_files (ingestion asynchrone)

Tables pour l'ingestion de connaissances en arrière-plan (worker arq) : un job
porte le statut + les compteurs, les fichiers téléversés sont stagés en `bytea`
puis purgés. Idempotent (`IF NOT EXISTS`) : sur une base vierge les tables
existent déjà (create_all depuis les modèles), sur une base déjà initialisée
elles sont créées ici.

Revision ID: 0004_ingestion_jobs
Revises: 0003_document_ingested_by
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0004_ingestion_jobs"
down_revision: str | None = "0003_document_ingested_by"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ingestion_jobs (
            id SERIAL PRIMARY KEY,
            org_id VARCHAR(255) NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'pending',
            created_by VARCHAR(255),
            files INTEGER NOT NULL DEFAULT 0,
            processed INTEGER NOT NULL DEFAULT 0,
            skipped_unchanged INTEGER NOT NULL DEFAULT 0,
            skipped_empty INTEGER NOT NULL DEFAULT 0,
            chunks INTEGER NOT NULL DEFAULT 0,
            rejected TEXT NOT NULL DEFAULT '',
            error TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            started_at TIMESTAMPTZ,
            finished_at TIMESTAMPTZ
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_ingestion_jobs_org_id ON ingestion_jobs (org_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_ingestion_jobs_status ON ingestion_jobs (status)")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS ingestion_job_files (
            id SERIAL PRIMARY KEY,
            job_id INTEGER NOT NULL REFERENCES ingestion_jobs (id) ON DELETE CASCADE,
            filename VARCHAR(1024) NOT NULL,
            content BYTEA NOT NULL
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_ingestion_job_files_job_id ON ingestion_job_files (job_id)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS ingestion_job_files")
    op.execute("DROP TABLE IF EXISTS ingestion_jobs")
