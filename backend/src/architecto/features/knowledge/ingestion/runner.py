"""Exécuteur d'un job d'ingestion — logique pure, sans dépendance à arq.

Appelé par le worker arq (`worker.py`) et directement testable. Fait tout le
travail lourd (chargement des fichiers, chunking, embedding, indexation) pour que
l'API reste non bloquante : elle n'a fait que stager les octets.
"""

from __future__ import annotations

import logging

from architecto.features.knowledge.ingestion.ingestor import Ingestor
from architecto.features.knowledge.ingestion.jobs import FAILED, SUCCEEDED, SqlIngestionJobStore
from architecto.features.knowledge.ingestion.loaders import LoadedDocument, load_bytes

logger = logging.getLogger(__name__)


def execute_job(store: SqlIngestionJobStore, ingestor: Ingestor, job_id: int) -> None:
    """Traite un job stagé : charge les fichiers, ingère, clôt le job."""
    job = store.get(job_id)
    if job is None:
        logger.warning("Job d'ingestion %s introuvable.", job_id)
        return

    store.mark_running(job_id)
    rejected = list(job.rejected)  # fichiers déjà écartés à la création (trop volumineux)
    try:
        docs: list[LoadedDocument] = []
        for name, data in store.staged_files(job_id):
            doc = load_bytes(name, data)
            if doc is None:
                rejected.append(f"{name} (non supporté ou vide)")
            else:
                docs.append(doc)
        summary = ingestor.ingest_documents(
            docs, org_id=job.org_id, ingested_by=job.created_by
        )
        store.finish(job_id, status=SUCCEEDED, summary=summary, rejected=rejected)
    except Exception as exc:  # on consigne l'échec dans le job
        logger.exception("Échec du job d'ingestion %s", job_id)
        store.finish(job_id, status=FAILED, rejected=rejected, error=str(exc))
