from dataclasses import dataclass, field

from architecto.features.knowledge import tools
from architecto.features.knowledge.tools import format_results, search_knowledge_base


@dataclass
class _Doc:
    page_content: str
    metadata: dict = field(default_factory=dict)


def test_format_results_numerote_et_source():
    docs = [
        _Doc("Contenu A", {"title": "ADR 1", "source": "/docs/adr-1.md"}),
        _Doc("Contenu B", {"title": "Patterns", "source": "/docs/patterns.md"}),
    ]
    out = format_results(docs)
    assert "[1] ADR 1 — /docs/adr-1.md" in out
    assert "Contenu A" in out
    assert "[2] Patterns — /docs/patterns.md" in out
    assert "Contenu B" in out


def test_format_results_metadonnees_manquantes():
    out = format_results([_Doc("sans meta")])
    assert "[1] (sans titre) — (source inconnue)" in out
    assert "sans meta" in out


class _FakeStore:
    def __init__(self, docs):
        self._docs = docs
        self.last_filter = None

    def similarity_search(self, query, k=4, filter=None):
        self.last_filter = filter
        return self._docs[:k]


def test_search_renvoie_extraits_sources(monkeypatch):
    docs = [_Doc("Extrait", {"title": "Doc", "source": "/docs/x.md"})]
    monkeypatch.setattr(tools, "get_vectorstore", lambda: _FakeStore(docs))

    result = search_knowledge_base.invoke({"query": "microservices"})
    assert "/docs/x.md" in result
    assert "Extrait" in result


def test_search_sans_resultat(monkeypatch):
    monkeypatch.setattr(tools, "get_vectorstore", lambda: _FakeStore([]))
    result = search_knowledge_base.invoke({"query": "rien"})
    assert result == "Aucun document pertinent trouvé."


def test_search_cloisonne_par_org_et_inclut_le_scope_global(monkeypatch):
    store = _FakeStore([_Doc("Extrait", {"title": "Doc", "source": "/x.md"})])
    monkeypatch.setattr(tools, "get_vectorstore", lambda: store)

    search_knowledge_base.invoke(
        {"query": "q"}, config={"configurable": {"org_id": "org-42"}}
    )
    # L'org de l'utilisateur ET la KB entreprise partagée.
    assert store.last_filter == {"org_id": {"$in": ["org-42", "__all__"]}}


def test_search_org_defaut_si_config_absente(monkeypatch):
    store = _FakeStore([])
    monkeypatch.setattr(tools, "get_vectorstore", lambda: store)

    search_knowledge_base.invoke({"query": "q"})
    assert store.last_filter == {"org_id": {"$in": ["default", "__all__"]}}


def test_search_scope_global_non_duplique(monkeypatch):
    store = _FakeStore([])
    monkeypatch.setattr(tools, "get_vectorstore", lambda: store)

    search_knowledge_base.invoke(
        {"query": "q"}, config={"configurable": {"org_id": "__all__"}}
    )
    assert store.last_filter == {"org_id": {"$in": ["__all__"]}}


def test_search_utilise_knowledge_scopes_multi_team(monkeypatch):
    """Si le serveur injecte `knowledge_scopes` (org + global + teams), on les
    utilise tels quels (chemin chat multi-team)."""
    store = _FakeStore([])
    monkeypatch.setattr(tools, "get_vectorstore", lambda: store)

    search_knowledge_base.invoke(
        {"query": "q"},
        config={"configurable": {"org_id": "org-x", "knowledge_scopes": ["org-x", "__all__", "team-a", "team-b"]}},
    )
    assert store.last_filter == {"org_id": {"$in": ["org-x", "__all__", "team-a", "team-b"]}}
