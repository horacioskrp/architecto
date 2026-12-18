"""Worker arq pour l'ingestion de connaissances en arrière-plan.

Lancé dans un conteneur dédié :
    arq architecto.features.knowledge.ingestion.worker.WorkerSettings

Il isole l'embedding (CPU-bound) du process API. Chaque tâche traite un job
stagé ; le travail lourd tourne dans un thread pour que le worker reste réactif.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, ClassVar

from arq.connections import RedisSettings

from architecto.core.config import settings
from architecto.features.knowledge.ingestion.adapters import PGVectorIndex, SqlDocumentStore
from architecto.features.knowledge.ingestion.ingestor import Ingestor
from architecto.features.knowledge.ingestion.jobs import SqlIngestionJobStore
from architecto.features.knowledge.ingestion.runner import execute_job

logger = logging.getLogger(__name__)


async def run_ingestion(ctx: dict[str, Any], job_id: int) -> None:
    """Tâche arq : traite un job d'ingestion (hors boucle via un thread)."""
    await asyncio.to_thread(execute_job, ctx["job_store"], ctx["ingestor"], job_id)


async def on_startup(ctx: dict[str, Any]) -> None:
    ctx["job_store"] = SqlIngestionJobStore()
    ctx["ingestor"] = Ingestor(SqlDocumentStore(), PGVectorIndex())
    reclaimed = ctx["job_store"].reclaim_stale()
    if reclaimed:
        logger.warning("%d job(s) d'ingestion orphelin(s) repassé(s) en échec.", reclaimed)


class WorkerSettings:
    """Configuration du worker arq (découverte par la CLI `arq`)."""

    functions: ClassVar = [run_ingestion]
    on_startup = on_startup
    redis_settings = RedisSettings.from_dsn(settings.queue.redis_url)
    max_jobs = 2  # évite la sursouscription CPU de l'embedding
    job_timeout = 1800  # 30 min — gros PDF
