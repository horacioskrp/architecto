from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.outputs import LLMResult


@dataclass(frozen=True)
class CallUsage:
    """Usage d'un appel LLM unique, tel que capté sur le callback."""

    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    model: str


class UsageCollector(BaseCallbackHandler):
    """Collecte l'usage de **chaque** appel LLM d'un tour d'agent.

    Branché via `config={"callbacks": [...]}` sur l'invocation du graphe : son
    `on_llm_end` est appelé à la fin de chaque appel modèle (triage, agent,
    boucles d'outils…). On lit l'usage standard LangChain (`usage_metadata` du
    message), avec repli sur `llm_output["token_usage"]`. Instance par tour :
    aucune synchronisation nécessaire (une seule tâche async consomme le graphe).
    """

    def __init__(self) -> None:
        self.calls: list[CallUsage] = []

    def on_llm_end(self, response: LLMResult, **kwargs: Any) -> None:
        llm_output = response.llm_output or {}
        default_model = str(llm_output.get("model_name") or llm_output.get("model") or "")

        for generation_list in response.generations:
            for generation in generation_list:
                message = getattr(generation, "message", None)
                usage = getattr(message, "usage_metadata", None) if message is not None else None
                if not usage:
                    continue
                prompt = int(usage.get("input_tokens") or 0)
                completion = int(usage.get("output_tokens") or 0)
                total = int(usage.get("total_tokens") or (prompt + completion))
                self.calls.append(
                    CallUsage(
                        prompt_tokens=prompt,
                        completion_tokens=completion,
                        total_tokens=total,
                        model=_model_of(message, default_model),
                    )
                )

        # Repli : certains providers ne posent l'usage que sur `llm_output`
        # (pas de `usage_metadata` sur le message). On n'enregistre alors qu'une
        # ligne pour l'appel, pour ne pas perdre la mesure.
        if not any(getattr(g, "message", None) and getattr(g.message, "usage_metadata", None)
                   for gl in response.generations for g in gl):
            token_usage = llm_output.get("token_usage") or {}
            prompt = int(token_usage.get("prompt_tokens") or 0)
            completion = int(token_usage.get("completion_tokens") or 0)
            total = int(token_usage.get("total_tokens") or (prompt + completion))
            if prompt or completion or total:
                self.calls.append(
                    CallUsage(
                        prompt_tokens=prompt,
                        completion_tokens=completion,
                        total_tokens=total,
                        model=default_model,
                    )
                )


def _model_of(message: Any, default_model: str) -> str:
    """Nom du modèle porté par le message (métadonnées), sinon le défaut du run."""
    metadata = getattr(message, "response_metadata", None) or {}
    return str(metadata.get("model_name") or metadata.get("model") or default_model)
