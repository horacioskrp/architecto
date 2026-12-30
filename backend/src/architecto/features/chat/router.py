import json
import logging
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse

from architecto.features.chat.ports import ChatAgent, get_chat_agent
from architecto.features.chat.schemas import ChatRequest, ChatResponse, ResumeRequest
from architecto.features.identity import (
    CurrentUser,
    MembershipResolver,
    get_membership_resolver,
    knowledge_read_scopes,
    require_corp_user,
)
from architecto.features.models import ModelCatalogService, get_model_service

logger = logging.getLogger(__name__)


def _resolve_model(service: ModelCatalogService, requested: str | None) -> str:
    """Résout le modèle demandé en clé concrète `"provider:model_id"` (défaut sinon)."""
    provider, model_id = service.resolve(requested)
    return f"{provider}:{model_id}"


# Message renvoyé quand des images accompagnent un modèle non-vision (clair, sans
# détail provider) — le garde-fou évite un appel voué à l'échec côté fournisseur.
_NO_VISION_MSG = (
    "Le modèle sélectionné ne peut pas lire les images. Choisissez un modèle "
    "compatible vision pour envoyer une image."
)


def _vision_ok(service: ModelCatalogService, resolved: str, images: list[str] | None) -> bool:
    """Vrai si aucune image, ou si le modèle résolu accepte les images (vision)."""
    if not images:
        return True
    provider, _, model_id = resolved.partition(":")
    return service.is_vision(provider, model_id)

# Mur d'authentification : toutes les routes du chat exigent un utilisateur corp
# (sans effet tant que AUTH_ENABLED=false — repli utilisateur de dev).
router = APIRouter(
    prefix="/chat",
    tags=["chat"],
    dependencies=[Depends(require_corp_user)],
)


@router.post("", response_model=ChatResponse)
async def chat(
    payload: ChatRequest,
    agent: ChatAgent = Depends(get_chat_agent),  # noqa: B008 — dépendance FastAPI
    user: CurrentUser = Depends(require_corp_user),  # noqa: B008 — dépendance FastAPI
    resolver: MembershipResolver = Depends(get_membership_resolver),  # noqa: B008
    models: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> ChatResponse:
    """Point d'entrée de conversation avec l'agent Architecto (réponse complète)."""
    scopes = knowledge_read_scopes(user, resolver)
    model = _resolve_model(models, payload.model)
    if not _vision_ok(models, model, payload.images):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_NO_VISION_MSG)
    answer = await agent.run(
        payload.message,
        payload.thread_id,
        payload.project,
        user.org_scope,
        scopes,
        user.sub,
        payload.workspace,
        model,
        payload.images,
    )
    return ChatResponse(thread_id=payload.thread_id, answer=answer)


def _sse(event: dict) -> str:
    """Sérialise un évènement au format Server-Sent Events."""
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


@router.post("/stream")
async def chat_stream(
    payload: ChatRequest,
    agent: ChatAgent = Depends(get_chat_agent),  # noqa: B008 — dépendance FastAPI
    user: CurrentUser = Depends(require_corp_user),  # noqa: B008 — dépendance FastAPI
    resolver: MembershipResolver = Depends(get_membership_resolver),  # noqa: B008
    models: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> StreamingResponse:
    """Diffuse la réponse de l'agent (Server-Sent Events).

    Évènements émis : `{type:"tool", name, phase}` (activité d'outil),
    `{type:"delta", text}` (tokens), puis `{type:"done", thread_id}`,
    ou `{type:"error", message}` en cas d'échec.
    """

    scopes = knowledge_read_scopes(user, resolver)
    model = _resolve_model(models, payload.model)
    vision_ok = _vision_ok(models, model, payload.images)

    async def event_source() -> AsyncIterator[str]:
        # Garde-fou vision : image + modèle non-vision → erreur claire sans appel provider.
        if not vision_ok:
            yield _sse({"type": "error", "message": _NO_VISION_MSG})
            return
        try:
            async for event in agent.stream(
                payload.message,
                payload.thread_id,
                payload.project,
                user.org_scope,
                scopes,
                user.sub,
                payload.workspace,
                model,
                payload.images,
            ):
                yield _sse(event)
            yield _sse({"type": "done", "thread_id": payload.thread_id})
        except Exception:
            # Le détail de l'erreur (traces, messages du provider, chemins, URLs
            # avec secrets) reste côté serveur ; le client ne reçoit qu'un message
            # générique pour éviter toute fuite d'information (SEC-4).
            logger.exception(
                "Echec du streaming de l'agent (thread_id=%s)", payload.thread_id
            )
            yield _sse(
                {
                    "type": "error",
                    "message": "Une erreur interne est survenue pendant la génération.",
                }
            )

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            # désactive le buffering nginx pour un flux immédiat
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/resume")
async def chat_resume(
    payload: ResumeRequest,
    agent: ChatAgent = Depends(get_chat_agent),  # noqa: B008 — dépendance FastAPI
    user: CurrentUser = Depends(require_corp_user),  # noqa: B008 — dépendance FastAPI
    resolver: MembershipResolver = Depends(get_membership_resolver),  # noqa: B008
    models: ModelCatalogService = Depends(get_model_service),  # noqa: B008
) -> StreamingResponse:
    """Reprend un tour interrompu avec le résultat d'une opération fichier du client.

    Même flux SSE que `/chat/stream` (`tool`, `delta`, éventuelle nouvelle
    `tool_request`, puis `done`/`error`).
    """

    scopes = knowledge_read_scopes(user, resolver)
    model = _resolve_model(models, payload.model)

    async def event_source() -> AsyncIterator[str]:
        try:
            async for event in agent.resume(
                payload.result,
                payload.thread_id,
                payload.project,
                user.org_scope,
                scopes,
                user.sub,
                model,
            ):
                yield _sse(event)
            yield _sse({"type": "done", "thread_id": payload.thread_id})
        except Exception:
            logger.exception(
                "Echec de la reprise de l'agent (thread_id=%s)", payload.thread_id
            )
            yield _sse(
                {
                    "type": "error",
                    "message": "Une erreur interne est survenue pendant la génération.",
                }
            )

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
