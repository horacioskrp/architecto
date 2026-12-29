"""Environnement Alembic — câblé sur les settings et les métadonnées de l'app.

L'URL vient de `settings.db.url` (pas du .ini), et `target_metadata` est le
`Base.metadata` de l'application : on importe tous les modèles pour qu'ils
s'enregistrent avant l'autogenerate.
"""

from __future__ import annotations

from logging.config import fileConfig

from sqlalchemy import create_engine

from alembic import context
from architecto.core.config import settings
from architecto.core.db import Base

# Enregistre toutes les tables sur Base.metadata (imports à effet de bord).
from architecto.features.knowledge.models import Document  # noqa: F401
from architecto.features.management.models import (  # noqa: F401
    AccessGrant,
    AuditEvent,
    Organization,
)
from architecto.features.memory.models import (  # noqa: F401
    ArchitectureDecision,
    Project,
)
from architecto.features.models.models import ModelConfig  # noqa: F401
from architecto.features.usage.models import TokenUsage  # noqa: F401

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _include_object(obj, name, type_, reflected, compare_to) -> bool:
    """Ignore les tables hors `Base.metadata` (créées par langchain-postgres :
    `langchain_pg_collection`, `langchain_pg_embedding`), pour qu'elles ne soient
    pas vues comme « à supprimer » par l'autogenerate / `alembic check`."""
    return not (type_ == "table" and reflected and name not in target_metadata.tables)


def _url() -> str:
    return settings.db.url


def run_migrations_offline() -> None:
    context.configure(
        url=_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        include_object=_include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(_url(), future=True)
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            include_object=_include_object,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
