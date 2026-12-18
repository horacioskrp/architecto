"""Révisions d'une source déjà ingérée : renommer le titre, déplacer la portée.

Ces opérations ne ré-uploadent pas le fichier : elles réutilisent le **texte des
chunks déjà stockés** dans pgvector (`index.fetch`) pour les réécrire —
métadonnée `title` pour le renommage, nouveaux ids/`org_id` pour le déplacement
(les ids de chunks dérivent de l'org, cf. `chunk_id`).
"""

from __future__ import annotations

from architecto.features.knowledge.ingestion.adapters import PGVectorIndex, SqlDocumentStore
from architecto.features.knowledge.ingestion.chunking import Chunk, chunk_id


class SourceNotFoundError(Exception):
    """La source n'existe pas dans la portée indiquée."""


class TargetExistsError(Exception):
    """Une source de même nom existe déjà dans la portée cible."""


def _chunks_for(
    source: str, *, org_id: str, title: str, content_hash: str, texts: list[tuple[int, str]]
) -> list[Chunk]:
    return [
        Chunk(
            id=chunk_id(source, index, org_id=org_id),
            text=text,
            metadata={
                "org_id": org_id,
                "source": source,
                "title": title,
                "chunk_index": index,
                "content_hash": content_hash,
            },
        )
        for index, text in texts
    ]


def retitle_source(
    store: SqlDocumentStore, index: PGVectorIndex, source: str, *, org_id: str, title: str
) -> None:
    """Change le titre d'une source (registre + métadonnée des chunks)."""
    detail = store.detail(source, org_id=org_id)
    if detail is None:
        raise SourceNotFoundError(source)
    texts = [(c.index, c.text) for c in index.fetch(source, org_id=org_id, chunk_count=detail.chunk_count)]
    # Mêmes ids (dépendent de org+source+index, pas du titre) → upsert la métadonnée.
    index.add(_chunks_for(source, org_id=org_id, title=title, content_hash=detail.content_hash, texts=texts))
    store.set_title(source, title, org_id=org_id)


def move_source(
    store: SqlDocumentStore, index: PGVectorIndex, source: str, *, from_org: str, to_org: str
) -> None:
    """Déplace une source d'une portée à une autre (ré-indexe ses chunks)."""
    if from_org == to_org:
        return
    detail = store.detail(source, org_id=from_org)
    if detail is None:
        raise SourceNotFoundError(source)
    if store.detail(source, org_id=to_org) is not None:
        raise TargetExistsError(source)
    texts = [(c.index, c.text) for c in index.fetch(source, org_id=from_org, chunk_count=detail.chunk_count)]
    # Nouveaux ids (dérivés de la portée cible) puis purge des anciens.
    index.add(_chunks_for(source, org_id=to_org, title=detail.title, content_hash=detail.content_hash, texts=texts))
    index.delete([chunk_id(source, i, org_id=from_org) for i in range(detail.chunk_count)])
    store.move(source, from_org=from_org, to_org=to_org)
