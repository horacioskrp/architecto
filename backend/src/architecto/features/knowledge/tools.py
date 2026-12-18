from collections.abc import Sequence
from typing import Any

from langchain_core.runnables import RunnableConfig
from langchain_core.tools import tool

from architecto.features.identity import DEFAULT_ORG, GLOBAL_SCOPE
from architecto.features.knowledge.vectorstore import get_vectorstore


def format_results(docs: Sequence[Any]) -> str:
    """Formate les extraits en les **numérotant** et en exposant leur source.

    Chaque bloc `[n] <titre> — <source>` permet à l'agent de citer précisément.
    """
    blocks = []
    for index, doc in enumerate(docs, start=1):
        metadata = getattr(doc, "metadata", None) or {}
        title = metadata.get("title") or "(sans titre)"
        source = metadata.get("source") or "(source inconnue)"
        blocks.append(f"[{index}] {title} — {source}\n{doc.page_content}")
    return "\n\n---\n\n".join(blocks)


def _org(config: RunnableConfig | None) -> str:
    """Cloisonnement : `org_id` porté par la config (injecté serveur), sinon défaut."""
    if not config:
        return DEFAULT_ORG
    return (config.get("configurable") or {}).get("org_id") or DEFAULT_ORG


def _read_scopes(config: RunnableConfig | None) -> list[str]:
    """Scopes de lecture de la base de connaissances.

    Si le serveur a injecté `knowledge_scopes` (org + global + **teams** de
    l'utilisateur, chemin chat), on les utilise tels quels. Sinon (CLI, tests)
    on retombe sur le scope de l'utilisateur **plus** la KB entreprise partagée
    (`GLOBAL_SCOPE`), dédupliqué si le scope est déjà le scope global.
    """
    configurable = (config.get("configurable") or {}) if config else {}
    scopes = configurable.get("knowledge_scopes")
    if scopes:
        return list(scopes)
    org = _org(config)
    return [org] if org == GLOBAL_SCOPE else [org, GLOBAL_SCOPE]


@tool
def search_knowledge_base(
    query: str,
    k: int = 4,
    config: RunnableConfig = None,  # injecté par LangChain (exclu du schéma LLM)
) -> str:
    """Recherche dans la base de connaissances d'architecture (patterns, ADR, best practices).

    À utiliser dès qu'une question porte sur des choix techniques documentés.
    Renvoie des extraits numérotés avec leur source, à citer dans la réponse.
    """
    store = get_vectorstore()
    # Cloisonnement multi-tenant : documents de l'org de l'utilisateur + KB entreprise.
    docs = store.similarity_search(query, k=k, filter={"org_id": {"$in": _read_scopes(config)}})
    if not docs:
        return "Aucun document pertinent trouvé."
    return format_results(docs)
