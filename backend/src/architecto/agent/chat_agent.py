from __future__ import annotations

import logging
from collections.abc import AsyncIterator

from architecto.agent.graph import resume_agent, run_agent, stream_agent
from architecto.agent.usage import UsageCollector
from architecto.features.chat.ports import ChatAgent
from architecto.features.usage.ports import UsageEvent, UsageRecorder

logger = logging.getLogger(__name__)


class GraphChatAgent(ChatAgent):
    """Implémentation du port `ChatAgent` par l'agent LangGraph.

    Vit dans la couche `agent` (autorisée à importer `features`), et est câblée
    à la feature `chat` par la racine de composition (`main.py`). Ainsi la
    feature ne remonte jamais vers la couche `agent`.

    Enregistre l'usage de tokens de chaque appel LLM du tour via un
    `UsageRecorder` injecté au composition root (None → pas d'enregistrement, ex.
    tests/CLI). L'enregistrement est best-effort : un échec n'interrompt jamais
    la conversation.
    """

    def __init__(self, recorder: UsageRecorder | None = None) -> None:
        self._recorder = recorder

    async def run(
        self,
        message: str,
        thread_id: str,
        project: str,
        org_id: str,
        knowledge_scopes: list[str],
        user_sub: str,
        workspace: str = "",
        model: str = "",
        images: list[str] | None = None,
    ) -> str:
        collector = UsageCollector()
        try:
            return await run_agent(
                message,
                thread_id,
                project,
                org_id,
                knowledge_scopes,
                callbacks=[collector],
                workspace=workspace,
                model=model,
                images=images,
            )
        finally:
            self._record(collector, user_sub, org_id, thread_id)

    async def stream(
        self,
        message: str,
        thread_id: str,
        project: str,
        org_id: str,
        knowledge_scopes: list[str],
        user_sub: str,
        workspace: str = "",
        model: str = "",
        images: list[str] | None = None,
    ) -> AsyncIterator[dict]:
        collector = UsageCollector()
        try:
            async for event in stream_agent(
                message,
                thread_id,
                project,
                org_id,
                knowledge_scopes,
                callbacks=[collector],
                workspace=workspace,
                model=model,
                images=images,
            ):
                yield event
        finally:
            self._record(collector, user_sub, org_id, thread_id)

    async def resume(
        self,
        result: str,
        thread_id: str,
        project: str,
        org_id: str,
        knowledge_scopes: list[str],
        user_sub: str,
        model: str = "",
    ) -> AsyncIterator[dict]:
        collector = UsageCollector()
        try:
            async for event in resume_agent(
                result,
                thread_id,
                project,
                org_id,
                knowledge_scopes,
                callbacks=[collector],
                model=model,
            ):
                yield event
        finally:
            self._record(collector, user_sub, org_id, thread_id)

    def _record(
        self, collector: UsageCollector, user_sub: str, org_id: str, thread_id: str
    ) -> None:
        """Persiste l'usage capté (une ligne par appel LLM). Jamais bloquant."""
        if self._recorder is None:
            return
        for call in collector.calls:
            try:
                self._recorder.record(
                    UsageEvent(
                        user_sub=user_sub,
                        org_id=org_id,
                        thread_id=thread_id,
                        prompt_tokens=call.prompt_tokens,
                        completion_tokens=call.completion_tokens,
                        total_tokens=call.total_tokens,
                        model=call.model,
                    )
                )
            except Exception:
                # L'enregistrement de l'usage ne doit jamais casser le chat.
                logger.warning("Echec d'enregistrement de l'usage de tokens", exc_info=True)
