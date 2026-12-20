"""organizations.enabled (team active/désactivée, défaut true)

Préalable au flux de suppression « désactiver → supprimer » : une team doit être
désactivée avant d'être supprimée. Idempotent (`IF NOT EXISTS`) : sur une base
vierge la colonne existe déjà (baseline depuis les modèles), sur une base déjà
initialisée elle est ajoutée avec la valeur `true`.

Revision ID: 0005_organization_enabled
Revises: 0004_ingestion_jobs
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0005_organization_enabled"
down_revision: str | None = "0004_ingestion_jobs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE organizations "
        "ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT true"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE organizations DROP COLUMN IF EXISTS enabled")
