"""usage_quota (plafonds mensuels de tokens par membre ou par team)

Table des quotas : une ligne par sujet plafonné (`subject_type` ∈ {user, team}).
Convention : illimité = absence de ligne. Idempotent (`IF NOT EXISTS`) : sur une
base vierge la table existe déjà (create_all depuis les modèles), sur une base
déjà initialisée elle est créée ici.

Revision ID: 0007_usage_quota
Revises: 0006_token_usage
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0007_usage_quota"
down_revision: str | None = "0006_token_usage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS usage_quota (
            id BIGSERIAL PRIMARY KEY,
            subject_type VARCHAR(16) NOT NULL,
            subject_id VARCHAR(255) NOT NULL,
            limit_tokens BIGINT NOT NULL,
            updated_by VARCHAR(255) NOT NULL DEFAULT '',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_usage_quota_subject UNIQUE (subject_type, subject_id)
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_usage_quota_subject_type ON usage_quota (subject_type)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_usage_quota_subject_id ON usage_quota (subject_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS usage_quota")
