"""baseline — schéma applicatif complet + extension pgvector

Migration d'adoption d'Alembic sur un projet jusque-là initialisé par
`scripts/init_db.py` (create_all). On recrée l'état des modèles via
`Base.metadata.create_all` (idempotent : `checkfirst=True` saute les tables
déjà présentes), de sorte qu'`alembic upgrade head` fonctionne aussi bien sur
une base vierge que sur une base déjà initialisée.

Revision ID: 0001_baseline
Revises:
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

# Imports à effet de bord : enregistrent toutes les tables sur Base.metadata.
import architecto.features.knowledge.models
import architecto.features.management.models
import architecto.features.memory.models  # noqa: F401
from alembic import op
from architecto.core.db import Base

revision: str = "0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    bind.execute(sa.text("CREATE EXTENSION IF NOT EXISTS vector"))
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    Base.metadata.drop_all(bind=op.get_bind())
