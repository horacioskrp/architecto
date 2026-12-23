"""token_usage (suivi de consommation de tokens LLM par utilisateur)

Table append-only : une ligne par appel LLM, imputée à `user_sub` (sub Keycloak)
et cloisonnée par `org_id`. Idempotent (`IF NOT EXISTS`) : sur une base vierge la
table existe déjà (create_all depuis les modèles), sur une base déjà initialisée
elle est créée ici.

Revision ID: 0006_token_usage
Revises: 0005_organization_enabled
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0006_token_usage"
down_revision: str | None = "0005_organization_enabled"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS token_usage (
            id BIGSERIAL PRIMARY KEY,
            user_sub VARCHAR(255) NOT NULL,
            org_id VARCHAR(255) NOT NULL,
            thread_id VARCHAR(255) NOT NULL DEFAULT '',
            model VARCHAR(128) NOT NULL DEFAULT '',
            prompt_tokens INTEGER NOT NULL DEFAULT 0,
            completion_tokens INTEGER NOT NULL DEFAULT 0,
            total_tokens INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_token_usage_user_sub ON token_usage (user_sub)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_token_usage_org_id ON token_usage (org_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_token_usage_created_at ON token_usage (created_at)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS token_usage")
