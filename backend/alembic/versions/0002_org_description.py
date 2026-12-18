"""organizations.description (texte, nullable)

Ajoute la description de team/organisation. Idempotent (`IF NOT EXISTS`) : sur
une base vierge la colonne existe déjà (créée par la baseline depuis les
modèles), sur une base déjà initialisée avant cette évolution elle est ajoutée.

Revision ID: 0002_org_description
Revises: 0001_baseline
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0002_org_description"
down_revision: str | None = "0001_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS description TEXT")


def downgrade() -> None:
    op.execute("ALTER TABLE organizations DROP COLUMN IF EXISTS description")
