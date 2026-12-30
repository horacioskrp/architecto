from collections.abc import AsyncIterator
from functools import lru_cache

from langchain_core.messages import HumanMessage
from langgraph.graph import END, START, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

from architecto.agent.nodes import agent_node, clarify_node, route_after_triage, triage_node
from architecto.agent.state import AgentState
from architecto.agent.tools import TOOLS
from architecto.features.identity import DEFAULT_ORG


def build_graph_with(checkpointer):
    """Construit et compile le graphe agentique avec un checkpointer donné.

    Flux : triage décide s'il faut clarifier.
    - clarification requise -> `clarify` (pose des questions) -> END
    - sinon -> `agent` <-> `tools` (boucle ReAct) -> END
    """
    graph = StateGraph(AgentState)
    graph.add_node("triage", triage_node)
    graph.add_node("clarify", clarify_node)
    graph.add_node("agent", agent_node)
    graph.add_node("tools", ToolNode(TOOLS))

    graph.add_edge(START, "triage")
    graph.add_conditional_edges(
        "triage", route_after_triage, {"clarify": "clarify", "agent": "agent"}
    )
    graph.add_edge("clarify", END)
    # tools_condition aiguille agent -> "tools" ou agent -> END (fin du tour)
    graph.add_conditional_edges("agent", tools_condition)
    graph.add_edge("tools", "agent")

    return graph.compile(checkpointer=checkpointer)


@lru_cache
def build_graph():
    """Graphe par défaut, checkpointer **en mémoire** (dev, tests, threads volatils)."""
    from langgraph.checkpoint.memory import MemorySaver

    return build_graph_with(MemorySaver())


# Graphe actif : surchargé au démarrage par un graphe adossé à Postgres
# (persistance durable des threads) via `set_graph` ; sinon défaut mémoire.
_active_graph = None


def set_graph(graph) -> None:
    """Fixe le graphe actif (persistance durable). `None` rétablit le défaut mémoire."""
    global _active_graph
    _active_graph = graph


def get_graph():
    """Graphe actif : l'override durable s'il est en place, sinon le défaut mémoire."""
    return _active_graph if _active_graph is not None else build_graph()


def _configize(
    thread_id: str,
    project: str,
    org_id: str,
    knowledge_scopes: list[str] | None = None,
    callbacks: list | None = None,
    model: str = "",
) -> dict:
    config: dict = {
        "configurable": {
            "thread_id": thread_id,
            "project": project,
            "org_id": org_id,
            # Scopes de lecture RAG (org + global + teams), composés serveur. None
            # hors chemin chat (CLI, tests) → l'outil retombe sur [org, global].
            "knowledge_scopes": knowledge_scopes,
            # Modèle choisi pour ce tour ("provider:model_id", résolu serveur).
            # Vide → les nœuds/outils retombent sur le modèle par défaut legacy.
            "model": model or None,
        }
    }
    # Handlers LangChain (ex. collecteur d'usage de tokens) propagés à tous les
    # appels modèle du tour. Omis si absent pour ne pas forcer de liste vide.
    if callbacks:
        config["callbacks"] = callbacks
    return config


def _pending_fs_interrupt(snapshot) -> dict | None:
    """Extrait la demande d'outil fichier en attente d'un état interrompu, s'il y en a.

    Quand un outil client appelle `interrupt({"type":"fs",...})`, le graphe se met en
    pause ; la charge utile se trouve dans `snapshot.tasks[*].interrupts[*].value`.
    Renvoie `{"op":..., "args":...}` ou `None`.
    """
    for task in getattr(snapshot, "tasks", ()) or ():
        for intr in getattr(task, "interrupts", ()) or ():
            value = getattr(intr, "value", None)
            if isinstance(value, dict) and value.get("type") == "fs":
                return {"op": value.get("op", ""), "args": value.get("args", {})}
    return None


async def _run_stream(app, payload, config) -> AsyncIterator[dict]:
    """Diffuse les évènements d'un tour (initial ou reprise) jusqu'à la fin ou la
    prochaine demande d'outil fichier.

    Émet `{type:"tool", name, phase}`, `{type:"delta", text}`, puis — si le graphe
    s'est interrompu sur un outil client — `{type:"tool_request", op, args}` (le tour
    s'arrête là ; le client exécute puis reprend). Sinon, si aucun token n'a été
    diffusé (chemin clarify / tour purement outillé), émet le contenu final en une fois.
    """
    streamed = False
    async for event in app.astream_events(payload, config=config, version="v2"):
        kind = event.get("event")
        if kind == "on_tool_start":
            yield {"type": "tool", "name": event.get("name", ""), "phase": "start"}
        elif kind == "on_tool_end":
            yield {"type": "tool", "name": event.get("name", ""), "phase": "end"}
        elif kind == "on_chat_model_stream":
            if event.get("metadata", {}).get("langgraph_node") != "agent":
                continue
            delta = _text(event["data"]["chunk"].content)
            if delta:
                streamed = True
                yield {"type": "delta", "text": delta}

    snapshot = await app.aget_state(config)
    pending = _pending_fs_interrupt(snapshot)
    if pending is not None:
        yield {"type": "tool_request", "op": pending["op"], "args": pending["args"]}
        return
    if not streamed:
        messages = snapshot.values.get("messages", [])
        if messages:
            content = _text(messages[-1].content)
            if content:
                yield {"type": "delta", "text": content}


def _text(content: object) -> str:
    """Aplati le contenu d'un chunk (str ou blocs) en texte."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for block in content:
            if isinstance(block, dict):
                parts.append(str(block.get("text", "")))
            else:
                parts.append(str(block))
        return "".join(parts)
    return str(content)


def _human_message(message: str, images: list[str] | None) -> HumanMessage:
    """Construit le message utilisateur, multimodal si des images sont jointes.

    Sans image : `content` reste une simple chaîne (comportement inchangé). Avec
    images : une liste de blocs `text` + `image_url` (data URLs base64), forme
    reconnue par les adaptateurs LangChain des providers vision.
    """
    if not images:
        return HumanMessage(content=message)
    blocks: list[dict] = [{"type": "text", "text": message}]
    blocks.extend({"type": "image_url", "image_url": {"url": url}} for url in images)
    return HumanMessage(content=blocks)


async def run_agent(
    message: str,
    thread_id: str = "default",
    project: str = "",
    org_id: str = DEFAULT_ORG,
    knowledge_scopes: list[str] | None = None,
    callbacks: list | None = None,
    workspace: str = "",
    model: str = "",
    images: list[str] | None = None,
) -> str:
    """Exécute un tour de conversation et renvoie la réponse texte de l'agent.

    `project` (optionnel) scope la mémoire long terme (save/recall_decisions) ;
    `org_id` cloisonne cette mémoire par organisation (injecté serveur).
    `knowledge_scopes` (optionnel) élargit la **lecture** RAG (org + global +
    teams de l'utilisateur) ; None → l'outil retombe sur [org, global].
    `callbacks` (optionnel) : handlers LangChain (ex. collecteur d'usage).
    `workspace` (optionnel) : nom du dossier de projet associé (outils fichier).
    `images` (optionnel) : data URLs base64 jointes (modèle vision requis).
    """
    app = get_graph()
    result = await app.ainvoke(
        {"messages": [_human_message(message, images)], "context": "", "workspace": workspace},
        config=_configize(thread_id, project, org_id, knowledge_scopes, callbacks, model),
    )
    return result["messages"][-1].content


async def stream_agent(
    message: str,
    thread_id: str = "default",
    project: str = "",
    org_id: str = DEFAULT_ORG,
    knowledge_scopes: list[str] | None = None,
    callbacks: list | None = None,
    workspace: str = "",
    model: str = "",
    images: list[str] | None = None,
) -> AsyncIterator[dict]:
    """Diffuse la réponse de l'agent en flux d'évènements structurés.

    Types émis :
    - `{"type": "tool", "name": <outil>, "phase": "start"|"end"}` — activité d'outil ;
    - `{"type": "delta", "text": <str>}` — tokens de la réponse finale ;
    - `{"type": "tool_request", "op": <str>, "args": <dict>}` — demande d'opération
      fichier à exécuter par le client ; le tour s'arrête là (reprise via `resume_agent`).

    `images` (optionnel) : data URLs base64 jointes au message (modèle vision requis).
    """
    app = get_graph()
    config = _configize(thread_id, project, org_id, knowledge_scopes, callbacks, model)
    inputs = {
        "messages": [_human_message(message, images)],
        "context": "",
        "workspace": workspace,
    }
    async for event in _run_stream(app, inputs, config):
        yield event


async def resume_agent(
    result: str,
    thread_id: str = "default",
    project: str = "",
    org_id: str = DEFAULT_ORG,
    knowledge_scopes: list[str] | None = None,
    callbacks: list | None = None,
    model: str = "",
) -> AsyncIterator[dict]:
    """Reprend un tour interrompu avec le résultat de l'opération fichier du client.

    `result` est le contenu (chaîne) renvoyé par le client pour l'outil fichier en
    attente ; il devient le `ToolMessage` et la boucle ReAct continue. Émet les mêmes
    types d'évènements que `stream_agent`, y compris une nouvelle `tool_request` si
    l'agent redemande une opération fichier.
    """
    from langgraph.types import Command

    app = get_graph()
    config = _configize(thread_id, project, org_id, knowledge_scopes, callbacks, model)
    async for event in _run_stream(app, Command(resume=result), config):
        yield event
