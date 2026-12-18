"""Port d'enfilement des jobs d'ingestion (arq/Redis).

Le pool Redis est créé **paresseusement** au premier enfilement : en mode
synchrone (`KNOWLEDGE_ASYNC_INGEST=false`, tests/CI) aucune connexion n'est
ouverte. `get_task_queue` est une dépendance FastAPI surchargée par un faux dans
les tests.
"""

from __future__ import annotations

from typing import Protocol

from arq import create_pool
from arq.connections import ArqRedis, RedisSettings

from architecto.core.config import settings

INGESTION_TASK = "run_ingestion"


class TaskQueue(Protocol):
    async def enqueue_ingestion(self, job_id: int) -> None: ...


class ArqTaskQueue:
    """File arq réelle — ouvre le pool Redis au premier enfilement."""

    def __init__(self, redis_url: str) -> None:
        self._redis_url = redis_url
        self._pool: ArqRedis | None = None

    async def enqueue_ingestion(self, job_id: int) -> None:
        if self._pool is None:
            self._pool = await create_pool(RedisSettings.from_dsn(self._redis_url))
        await self._pool.enqueue_job(INGESTION_TASK, job_id)


_queue: ArqTaskQueue | None = None


def get_task_queue() -> TaskQueue:
    """Singleton process (pool Redis partagé, créé à la demande)."""
    global _queue
    if _queue is None:
        _queue = ArqTaskQueue(settings.queue.redis_url)
    return _queue
