from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

from architecto.core.config import settings
from architecto.features.knowledge.ingestion.chunking import Chunk, chunk_id
from architecto.features.knowledge.ingestion.ingestor import SourceRecord
from architecto.features.knowledge.models import Document
from architecto.features.knowledge.vectorstore import get_vectorstore


@dataclass
class SourceInfo:
    """Vue d'une source ingérée, pour l'affichage/gestion côté client."""

    source: str
    title: str
    chunk_count: int
    org_id: str = ""
    ingested_by: str | None = None
    updated_at: str | None = None


@dataclass
class ChunkInfo:
    """Un chunk indexé (pour l'affichage détaillé d'une source)."""

    index: int
    text: str


@dataclass
class DocumentDetail:
    """Vue complète d'une source (métadonnées + ses chunks)."""

    source: str
    title: str
    org_id: str
    chunk_count: int
    content_hash: str
    ingested_by: str | None
    created_at: str | None
    updated_at: str | None


class SqlDocumentStore:
    """Registre des sources sur la table `documents` (moteur SQLAlchemy synchrone)."""

    def __init__(self) -> None:
        self._engine = create_engine(settings.db.url, future=True)

    def get(self, source: str, *, org_id: str) -> SourceRecord | None:
        with Session(self._engine) as session:
            doc = session.scalar(
                select(Document).where(Document.source == source, Document.org_id == org_id)
            )
            if doc is None:
                return None
            return SourceRecord(doc.source, doc.content_hash, doc.chunk_count)

    def save(
        self,
        source: str,
        title: str,
        content_hash: str,
        chunk_count: int,
        *,
        org_id: str,
        ingested_by: str | None = None,
    ) -> None:
        with Session(self._engine) as session:
            doc = session.scalar(
                select(Document).where(Document.source == source, Document.org_id == org_id)
            )
            if doc is None:
                session.add(
                    Document(
                        org_id=org_id,
                        source=source,
                        title=title,
                        content_hash=content_hash,
                        chunk_count=chunk_count,
                        ingested_by=ingested_by,
                    )
                )
            else:
                doc.title = title
                doc.content_hash = content_hash
                doc.chunk_count = chunk_count
                if ingested_by is not None:
                    doc.ingested_by = ingested_by
            session.commit()

    def clear(self) -> None:
        with Session(self._engine) as session:
            session.execute(delete(Document))
            session.commit()

    @staticmethod
    def _info(d: Document) -> SourceInfo:
        return SourceInfo(
            source=d.source,
            title=d.title,
            chunk_count=d.chunk_count,
            org_id=d.org_id,
            ingested_by=d.ingested_by,
            updated_at=d.updated_at.isoformat() if d.updated_at else None,
        )

    def list_all(self, *, org_id: str) -> list[SourceInfo]:
        """Sources ingérées de l'org, les plus récentes d'abord."""
        with Session(self._engine) as session:
            docs = session.scalars(
                select(Document)
                .where(Document.org_id == org_id)
                .order_by(Document.updated_at.desc())
            ).all()
            return [self._info(d) for d in docs]

    def list_every(self) -> list[SourceInfo]:
        """Sources de **toutes** les portées (vue admin), les plus récentes d'abord."""
        with Session(self._engine) as session:
            docs = session.scalars(
                select(Document).order_by(Document.updated_at.desc())
            ).all()
            return [self._info(d) for d in docs]

    def detail(self, source: str, *, org_id: str) -> DocumentDetail | None:
        """Métadonnées complètes d'une source, ou None si absente de la portée."""
        with Session(self._engine) as session:
            d = session.scalar(
                select(Document).where(Document.source == source, Document.org_id == org_id)
            )
            if d is None:
                return None
            return DocumentDetail(
                source=d.source,
                title=d.title,
                org_id=d.org_id,
                chunk_count=d.chunk_count,
                content_hash=d.content_hash,
                ingested_by=d.ingested_by,
                created_at=d.created_at.isoformat() if d.created_at else None,
                updated_at=d.updated_at.isoformat() if d.updated_at else None,
            )

    def set_title(self, source: str, title: str, *, org_id: str) -> bool:
        """Change le titre d'une source. Renvoie False si la source est absente."""
        with Session(self._engine) as session:
            d = session.scalar(
                select(Document).where(Document.source == source, Document.org_id == org_id)
            )
            if d is None:
                return False
            d.title = title
            session.commit()
            return True

    def move(self, source: str, *, from_org: str, to_org: str) -> None:
        """Déplace la trace d'une source vers une autre portée (met à jour `org_id`)."""
        with Session(self._engine) as session:
            d = session.scalar(
                select(Document).where(
                    Document.source == source, Document.org_id == from_org
                )
            )
            if d is not None:
                d.org_id = to_org
                session.commit()

    def remove(self, source: str, *, org_id: str) -> int | None:
        """Supprime la trace d'une source de l'org. Renvoie son `chunk_count`, ou None."""
        with Session(self._engine) as session:
            doc = session.scalar(
                select(Document).where(Document.source == source, Document.org_id == org_id)
            )
            if doc is None:
                return None
            count = doc.chunk_count
            session.delete(doc)
            session.commit()
            return count


class PGVectorIndex:
    """Index vectoriel adossé à pgvector (via langchain-postgres)."""

    def __init__(self) -> None:
        self._store = get_vectorstore()

    def add(self, chunks: list[Chunk]) -> None:
        if not chunks:
            return
        self._store.add_texts(
            texts=[c.text for c in chunks],
            metadatas=[c.metadata for c in chunks],
            ids=[c.id for c in chunks],
        )

    def delete(self, ids: list[str]) -> None:
        if ids:
            self._store.delete(ids=ids)

    def fetch(self, source: str, *, org_id: str, chunk_count: int) -> list[ChunkInfo]:
        """Récupère le texte des chunks d'une source, ordonnés par index."""
        ids = [chunk_id(source, i, org_id=org_id) for i in range(chunk_count)]
        docs = {d.id: d for d in self._store.get_by_ids(ids)}
        out: list[ChunkInfo] = []
        for i, cid in enumerate(ids):
            d = docs.get(cid)
            if d is not None:
                out.append(ChunkInfo(index=i, text=d.page_content))
        return out

    def clear(self) -> None:
        self._store.delete_collection()
        self._store.create_collection()
