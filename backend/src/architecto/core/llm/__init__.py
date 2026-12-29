"""Couche LLM agnostique du provider (pattern Adapter + Registry).

Sélection du provider via la config :
- chat       -> `settings.llm.provider`        (anthropic | openai | google | deepseek)
- embeddings -> `settings.embeddings.provider` (openai | google)

API publique : `get_chat_model()` et `get_embeddings()`.
"""

# Importe les adaptateurs pour peupler les registres.
from architecto.core.llm import providers  # noqa: F401
from architecto.core.llm.base import ChatAdapter, EmbeddingAdapter
from architecto.core.llm.catalog import (
    CHAT_CATALOG,
    CHAT_PROVIDERS,
    PROVIDER_LABELS,
    CatalogModel,
    catalog_for,
    catalog_model,
)
from architecto.core.llm.registry import (
    get_chat_model,
    get_embeddings,
    register_chat,
    register_embedding,
)
from architecto.core.llm.resolve import (
    configured_providers,
    get_chat_model_for,
    parse_model,
    provider_is_configured,
    resolve_chat_model,
)

__all__ = [
    "CHAT_CATALOG",
    "CHAT_PROVIDERS",
    "PROVIDER_LABELS",
    "CatalogModel",
    "ChatAdapter",
    "EmbeddingAdapter",
    "catalog_for",
    "catalog_model",
    "configured_providers",
    "get_chat_model",
    "get_chat_model_for",
    "get_embeddings",
    "parse_model",
    "provider_is_configured",
    "register_chat",
    "register_embedding",
    "resolve_chat_model",
]
