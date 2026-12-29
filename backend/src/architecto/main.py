import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from architecto.agent.chat_agent import GraphChatAgent
from architecto.agent.checkpointer import postgres_checkpointer
from architecto.agent.graph import build_graph_with, set_graph
from architecto.api.ratelimit import RateLimitMiddleware
from architecto.api.v1.router import api_router
from architecto.core.config import settings
from architecto.features.chat.ports import get_chat_agent
from architecto.features.identity import (
    get_keycloak_verifier,
    get_membership_resolver,
    get_token_verifier,
)
from architecto.features.management import (
    SqlMembershipResolver,
    build_default_service,
    get_management_service,
)
from architecto.features.management.adapters import SqlAuditStore
from architecto.features.models import (
    ModelCatalogService,
    SqlModelConfigRepository,
    get_model_service,
)
from architecto.features.usage import (
    SqlQuotaRepository,
    SqlUsageRepository,
    UsageService,
    get_usage_service,
)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Câble un graphe à persistance durable si `AGENT_CHECKPOINTER=postgres`.

    Sinon on ne fait rien : l'agent utilise le graphe par défaut (checkpointer
    en mémoire), threads volatils — adapté au dev et aux tests.
    """
    if settings.agent.checkpointer == "postgres":
        async with postgres_checkpointer() as saver:
            set_graph(build_graph_with(saver))
            try:
                yield
            finally:
                set_graph(None)
    else:
        yield


def _configure_langsmith() -> None:
    """Propage la config LangSmith aux variables d'env lues par LangChain."""
    if not settings.langsmith.enabled:
        return
    os.environ.setdefault("LANGSMITH_TRACING", "true")
    os.environ.setdefault("LANGSMITH_API_KEY", settings.langsmith.api_key.get_secret_value())
    os.environ.setdefault("LANGSMITH_PROJECT", settings.langsmith.project)
    os.environ.setdefault("LANGSMITH_ENDPOINT", settings.langsmith.endpoint)


def create_app() -> FastAPI:
    _configure_langsmith()

    app = FastAPI(
        title=settings.app.name,
        version="0.1.0",
        debug=settings.app.debug,
        lifespan=lifespan,
    )

    # Rate limiting ajouté avant CORS pour que CORS reste le middleware le plus
    # externe (les réponses 429 portent ainsi les en-têtes CORS). La santé est
    # exemptée pour ne pas gêner les sondes de disponibilité.
    if settings.ratelimit.enabled:
        app.add_middleware(
            RateLimitMiddleware,
            limit=settings.ratelimit.requests,
            window_seconds=settings.ratelimit.window_seconds,
            exempt_paths={f"{settings.app.api_v1_prefix}/health"},
        )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors.origins,
        allow_credentials=settings.cors.allow_credentials,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Racine de composition : on injecte l'implémentation concrète du port
    # ChatAgent (agent LangGraph) que la feature chat consomme via abstraction.
    # On passe par une factory *parameterless* (pas la classe directement) :
    # `ChatAgent` est un `Protocol` et `GraphChatAgent` n'a pas d'`__init__`, donc
    # elle hérite du `__init__(self, *args, **kwargs)` de `Protocol`. Enregistrer
    # la classe ferait voir ce `*args/**kwargs` à FastAPI, qui le prendrait pour
    # des query params requis → 422 sur /chat et /chat/stream.
    # Repository d'usage de tokens (SQL) partagé : l'agent y enregistre la
    # consommation de chaque appel LLM, la console Manager l'y relit (agrégée).
    usage_repository = SqlUsageRepository()

    chat_agent = GraphChatAgent(recorder=usage_repository)
    app.dependency_overrides[get_chat_agent] = lambda: chat_agent

    # Vérificateur de token (Keycloak/JWKS) injecté de même. Sans effet tant que
    # AUTH_ENABLED=false et qu'aucun endpoint n'exige d'auth (protection en P2).
    app.dependency_overrides[get_token_verifier] = get_keycloak_verifier

    # Service de gestion (orgs/grants/audit) adossé aux stores SQL.
    app.dependency_overrides[get_management_service] = build_default_service

    # Service d'usage (agrégation par utilisateur + quotas) adossé aux stores SQL.
    # Le repository de quota et le journal d'audit sont injectés pour la gestion
    # des plafonds mensuels (lecture + écriture journalisée) depuis la console.
    quota_repository = SqlQuotaRepository()
    app.dependency_overrides[get_usage_service] = lambda: UsageService(
        usage_repository, quota_repository, SqlAuditStore()
    )

    # Catalogue de modèles LLM (activation + défaut + customs) adossé au store SQL,
    # avec journal d'audit. Consommé par la console (admin) et le sélecteur de
    # modèle de l'app (lecture des modèles activés + résolution côté chat).
    model_repository = SqlModelConfigRepository()
    app.dependency_overrides[get_model_service] = lambda: ModelCatalogService(
        model_repository, SqlAuditStore()
    )

    # Résolveur d'appartenance (teams d'un sujet via les grants) : compose les
    # scopes de lecture RAG multi-team côté chat, sans couplage chat → management.
    app.dependency_overrides[get_membership_resolver] = SqlMembershipResolver

    app.include_router(api_router, prefix=settings.app.api_v1_prefix)
    return app


app = create_app()
