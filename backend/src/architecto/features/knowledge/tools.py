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
    """Scopes de lecture : le scope de l'utilisateur **plus** la KB entreprise.

    L'employé voit toujours les documents de son organisation ET ceux ingérés par
    un admin sous le scope global partagé (`GLOBAL_SCOPE`). Dédupliqué pour le cas
    où le scope de l'utilisateur serait déjà le scope global.
    """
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
