"""organizations.color (couleur d'identité de la team, hex #RRGGBB)

Choisie à la création (sélecteur ou aléatoire). Colonne nullable : les teams
existantes sont rétro-remplies avec une couleur de la palette (déterministe par
id) pour que les visuels (pastilles, donut d'usage) soient immédiatement colorés.
Idempotent (`IF NOT EXISTS`) : sur une base vierge la colonne existe déjà
(baseline depuis les modèles).

Revision ID: 0008_org_color
Revises: 0007_usage_quota
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0008_org_color"
down_revision: str | None = "0007_usage_quota"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Doit rester aligné avec TEAM_COLOR_PALETTE côté service.
_PALETTE = (
    "#6366f1,#06b6d4,#10b981,#f59e0b,#ec4899,#8b5cf6,#ef4444,#14b8a6,#3b82f6,#a855f7"
)


def upgrade() -> None:
    op.execute("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS color VARCHAR(7)")
    # Rétro-remplissage déterministe des teams sans couleur (palette indexée par id).
    op.execute(
        "UPDATE organizations "
        f"SET color = (string_to_array('{_PALETTE}', ','))[(id % 10) + 1] "
        "WHERE color IS NULL"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE organizations DROP COLUMN IF EXISTS color")
