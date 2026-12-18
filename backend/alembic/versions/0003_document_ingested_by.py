"""documents.ingested_by (sujet ayant ingéré, nullable)

Trace l'auteur d'une ingestion pour l'affichage/gestion côté console Manager.
Idempotent (`IF NOT EXISTS`) : sur une base vierge la colonne existe déjà
(créée par la baseline depuis les modèles), sur une base déjà initialisée avant
cette évolution elle est ajoutée.

Revision ID: 0003_document_ingested_by
Revises: 0002_org_description
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0003_document_ingested_by"
down_revision: str | None = "0002_org_description"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE documents ADD COLUMN IF NOT EXISTS ingested_by VARCHAR(255)")


def downgrade() -> None:
    op.execute("ALTER TABLE documents DROP COLUMN IF EXISTS ingested_by")
