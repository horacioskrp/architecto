"""Tests des révisions de source (renommage de titre, déplacement de portée).

Store et index réels remplacés par des faux en mémoire : on vérifie la
réécriture des chunks (ids, métadonnée titre, portée) et les erreurs.
"""

from __future__ import annotations

import pytest

from architecto.features.knowledge.ingestion.adapters import ChunkInfo, DocumentDetail
from architecto.features.knowledge.ingestion.chunking import chunk_id
from architecto.features.knowledge.ingestion.revise import (
    SourceNotFoundError,
    TargetExistsError,
    move_source,
    retitle_source,
)


class FakeStore:
    def __init__(self) -> None:
        # (org, source) -> DocumentDetail
        self.docs: dict[tuple[str, str], DocumentDetail] = {}

    def add(self, source: str, *, org_id: str, title: str, chunk_count: int) -> None:
        self.docs[(org_id, source)] = DocumentDetail(
            source=source, title=title, org_id=org_id, chunk_count=chunk_count,
            content_hash="h", ingested_by="u", created_at=None, updated_at=None,
        )

    def detail(self, source: str, *, org_id: str) -> DocumentDetail | None:
        return self.docs.get((org_id, source))

    def set_title(self, source: str, title: str, *, org_id: str) -> bool:
        d = self.docs.get((org_id, source))
        if d is None:
            return False
        self.docs[(org_id, source)] = DocumentDetail(**{**d.__dict__, "title": title})
        return True

    def move(self, source: str, *, from_org: str, to_org: str) -> None:
        d = self.docs.pop((from_org, source), None)
        if d is not None:
            self.docs[(to_org, source)] = DocumentDetail(**{**d.__dict__, "org_id": to_org})


class FakeIndex:
    def __init__(self) -> None:
        self.chunks: dict[str, dict] = {}  # id -> {text, metadata}

    def seed(self, source: str, *, org_id: str, texts: list[str], title: str) -> None:
        for i, t in enumerate(texts):
            self.chunks[chunk_id(source, i, org_id=org_id)] = {
                "text": t,
                "metadata": {"org_id": org_id, "source": source, "title": title, "chunk_index": i},
            }

    def fetch(self, source: str, *, org_id: str, chunk_count: int) -> list[ChunkInfo]:
        out = []
        for i in range(chunk_count):
            c = self.chunks.get(chunk_id(source, i, org_id=org_id))
            if c is not None:
                out.append(ChunkInfo(index=i, text=c["text"]))
        return out

    def add(self, chunks) -> None:
        for c in chunks:
            self.chunks[c.id] = {"text": c.text, "metadata": c.metadata}

    def delete(self, ids: list[str]) -> None:
        for i in ids:
            self.chunks.pop(i, None)


def _setup(org="org-a", source="doc.md", title="Ancien", n=2):
    store, index = FakeStore(), FakeIndex()
    store.add(source, org_id=org, title=title, chunk_count=n)
    index.seed(source, org_id=org, texts=[f"t{i}" for i in range(n)], title=title)
    return store, index


def test_retitle_met_a_jour_titre_et_metadonnee_chunks():
    store, index = _setup()
    retitle_source(store, index, "doc.md", org_id="org-a", title="Nouveau")
    assert store.detail("doc.md", org_id="org-a").title == "Nouveau"
    # mêmes ids, métadonnée titre mise à jour
    cid = chunk_id("doc.md", 0, org_id="org-a")
    assert index.chunks[cid]["metadata"]["title"] == "Nouveau"


def test_retitle_source_absente_leve():
    store, index = _setup()
    with pytest.raises(SourceNotFoundError):
        retitle_source(store, index, "autre.md", org_id="org-a", title="X")


def test_move_reindexe_les_chunks_dans_la_cible():
    store, index = _setup(n=2)
    move_source(store, index, "doc.md", from_org="org-a", to_org="org-b")
    # registre déplacé
    assert store.detail("doc.md", org_id="org-a") is None
    assert store.detail("doc.md", org_id="org-b").title == "Ancien"
    # anciens ids purgés, nouveaux présents avec le texte préservé
    assert chunk_id("doc.md", 0, org_id="org-a") not in index.chunks
    new_id = chunk_id("doc.md", 0, org_id="org-b")
    assert index.chunks[new_id]["text"] == "t0"
    assert index.chunks[new_id]["metadata"]["org_id"] == "org-b"


def test_move_vers_portee_occupee_leve_conflit():
    store, index = _setup()
    store.add("doc.md", org_id="org-b", title="Déjà là", chunk_count=1)
    with pytest.raises(TargetExistsError):
        move_source(store, index, "doc.md", from_org="org-a", to_org="org-b")


def test_move_meme_portee_est_noop():
    store, index = _setup()
    move_source(store, index, "doc.md", from_org="org-a", to_org="org-a")
    assert store.detail("doc.md", org_id="org-a") is not None
