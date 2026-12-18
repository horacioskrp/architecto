from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from architecto.features.identity import DEFAULT_ORG
from architecto.features.knowledge.ingestion.chunking import (
    DEFAULT_CHUNK_OVERLAP,
    DEFAULT_CHUNK_SIZE,
    Chunk,
    chunk_document,
    chunk_id,
    content_hash,
)
from architecto.features.knowledge.ingestion.loaders import (
    LoadedDocument,
    iter_files,
    load_file,
)


@dataclass
class SourceRecord:
    """Trace d'une source déjà ingérée (issue de la table Document)."""

    source: str
    content_hash: str
    chunk_count: int


class DocumentStore(Protocol):
    """Registre des sources (table Document), cloisonné par `org_id`."""

    def get(self, source: str, *, org_id: str) -> SourceRecord | None: ...
    def save(
        self,
        source: str,
        title: str,
        content_hash: str,
        chunk_count: int,
        *,
        org_id: str,
        ingested_by: str | None = None,
    ) -> None: ...
    def clear(self) -> None: ...


class VectorIndex(Protocol):
    """Index vectoriel (pgvector)."""

    def add(self, chunks: list[Chunk]) -> None: ...
    def delete(self, ids: list[str]) -> None: ...
    def clear(self) -> None: ...


@dataclass
class IngestSummary:
    processed: int = 0  # fichiers (ré)ingérés
    skipped_unchanged: int = 0
    skipped_empty: int = 0
    chunks: int = 0


class Ingestor:
    """Orchestration : load -> hash -> (skip|delete-by-source) -> chunk -> upsert -> trace."""

    def __init__(
        self,
        store: DocumentStore,
        index: VectorIndex,
        *,
        chunk_size: int = DEFAULT_CHUNK_SIZE,
        chunk_overlap: int = DEFAULT_CHUNK_OVERLAP,
    ) -> None:
        self._store = store
        self._index = index
        self._chunk_size = chunk_size
        self._chunk_overlap = chunk_overlap

    def ingest_path(
        self, root: Path, *, org_id: str = DEFAULT_ORG, reset: bool = False
    ) -> IngestSummary:
        summary = IngestSummary()
        if reset:
            self._reset()
        for path in iter_files(root):
            self._ingest_doc(load_file(path), summary, org_id=org_id)
        return summary

    def ingest_documents(
        self,
        docs: Iterable[LoadedDocument],
        *,
        org_id: str = DEFAULT_ORG,
        reset: bool = False,
        ingested_by: str | None = None,
    ) -> IngestSummary:
        """Ingère des documents déjà chargés (ex. téléversés depuis le client)."""
        summary = IngestSummary()
        if reset:
            self._reset()
        for doc in docs:
            self._ingest_doc(doc, summary, org_id=org_id, ingested_by=ingested_by)
        return summary

    def _reset(self) -> None:
        self._index.clear()
        self._store.clear()

    def _ingest_doc(
        self,
        doc: LoadedDocument | None,
        summary: IngestSummary,
        *,
        org_id: str,
        ingested_by: str | None = None,
    ) -> None:
        if doc is None:  # format non supporté (déjà filtré) ou contenu vide
            summary.skipped_empty += 1
            return

        new_hash = content_hash(doc.text)
        existing = self._store.get(doc.source, org_id=org_id)
        if existing is not None and existing.content_hash == new_hash:
            summary.skipped_unchanged += 1
            return

        # delete-by-source : purge les anciens chunks (de cette org) avant de réinsérer
        if existing is not None:
            self._index.delete(
                [chunk_id(doc.source, i, org_id=org_id) for i in range(existing.chunk_count)]
            )

        chunks = chunk_document(
            doc,
            org_id=org_id,
            hash_=new_hash,
            chunk_size=self._chunk_size,
            chunk_overlap=self._chunk_overlap,
        )
        self._index.add(chunks)
        self._store.save(
            doc.source, doc.title, new_hash, len(chunks), org_id=org_id, ingested_by=ingested_by
        )
        summary.processed += 1
        summary.chunks += len(chunks)
