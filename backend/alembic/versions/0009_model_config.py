"""model_config (overrides d'administration des modèles LLM)

Une ligne par `(provider, model_id)` activé/custom/défaut, posée par-dessus le
catalogue curé du code. Idempotent (`IF NOT EXISTS`) : sur une base vierge la
table existe déjà (create_all depuis les modèles), sur une base déjà initialisée
elle est créée ici.

Revision ID: 0009_model_config
Revises: 0008_org_color
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0009_model_config"
down_revision: str | None = "0008_org_color"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS model_config (
            id SERIAL PRIMARY KEY,
            provider VARCHAR(32) NOT NULL,
            model_id VARCHAR(128) NOT NULL,
            label VARCHAR(128),
            enabled BOOLEAN NOT NULL DEFAULT false,
            is_default BOOLEAN NOT NULL DEFAULT false,
            custom BOOLEAN NOT NULL DEFAULT false,
            updated_by VARCHAR(255) NOT NULL DEFAULT '',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_model_config UNIQUE (provider, model_id)
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_model_config_provider ON model_config (provider)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS model_config")
