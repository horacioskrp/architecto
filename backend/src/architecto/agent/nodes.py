from typing import Literal

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from pydantic import BaseModel, Field

from architecto.agent.prompts import SYSTEM_PROMPT, TRIAGE_PROMPT
from architecto.agent.state import AgentState
from architecto.agent.tools import TOOLS
from architecto.core.llm import get_chat_model_for


def _flatten_text(content: object) -> str:
    """Texte brut d'un contenu de message (chaîne ou blocs multimodaux)."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, dict) and block.get("type") == "text":
                parts.append(str(block.get("text", "")))
        return "\n".join(p for p in parts if p)
    return str(content)


def _text_only(messages: list[BaseMessage]) -> list[BaseMessage]:
    """Remplace tout message multimodal (texte+images) par sa seule partie texte.

    Le triage ne classe que du texte : inutile — et coûteux — d'envoyer les images
    au modèle (et évite les écueils structured-output + image selon le provider).
    """
    out: list[BaseMessage] = []
    for m in messages:
        if isinstance(m.content, list):
            out.append(HumanMessage(content=_flatten_text(m.content)))
        else:
            out.append(m)
    return out


class Triage(BaseModel):
    """Décision de triage : faut-il clarifier avant de répondre ?"""

    needs_clarification: bool = Field(
        description="True si des informations essentielles manquent pour proposer une architecture."
    )
    questions: list[str] = Field(
        default_factory=list,
        description="Questions de clarification ciblées (uniquement si needs_clarification).",
    )


def triage_node(state: AgentState, config: RunnableConfig) -> dict:
    """Évalue si des informations essentielles manquent (sortie structurée)."""
    llm = get_chat_model_for(config).with_structured_output(Triage)
    decision = llm.invoke([SystemMessage(content=TRIAGE_PROMPT), *_text_only(state["messages"])])
    return {
        "needs_clarification": bool(decision.needs_clarification),
        "questions": list(decision.questions),
    }


def route_after_triage(state: AgentState) -> Literal["clarify", "agent"]:
    """Aiguille : vers la clarification si besoin, sinon vers l'agent."""
    return "clarify" if state.get("needs_clarification") else "agent"


def clarify_node(state: AgentState) -> dict:
    """Émet un message posant les questions de clarification, puis termine le tour."""
    questions = state.get("questions") or []
    intro = "Pour te proposer une architecture pertinente, il me manque quelques précisions :"
    body = "\n".join(f"- {q}" for q in questions)
    content = f"{intro}\n{body}" if body else intro
    return {"messages": [AIMessage(content=content)]}


def _workspace_note(workspace: str) -> str:
    """Ligne d'en-tête indiquant le dossier de projet associé, ou vide si aucun."""
    ws = (workspace or "").strip()
    return f"Dossier de projet associé : {ws}\n\n" if ws else ""


def agent_node(state: AgentState, config: RunnableConfig) -> dict:
    """Nœud principal : le LLM (avec tools liés) répond ou demande un appel d'outil."""
    llm = get_chat_model_for(config).bind_tools(TOOLS)
    system = SystemMessage(
        content=SYSTEM_PROMPT.format(
            context=state.get("context", ""),
            workspace=_workspace_note(state.get("workspace", "")),
        )
    )
    response = llm.invoke([system, *state["messages"]])
    return {"messages": [response]}
