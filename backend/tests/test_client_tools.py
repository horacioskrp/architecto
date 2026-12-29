"""Protocole des outils fichier « côté client » : interrupt → tool_request → resume."""

from types import SimpleNamespace

import pytest
from langchain_core.messages import AIMessage

from architecto.agent import graph as graphmod
from architecto.agent import nodes
from architecto.agent.client_tools import CLIENT_TOOL_NAMES
from architecto.agent.graph import _pending_fs_interrupt, resume_agent, stream_agent


async def _collect(agen):
    return [chunk async for chunk in agen]


def test_client_tool_names():
    assert CLIENT_TOOL_NAMES == {"list_dir", "read_file", "write_file", "edit_file", "delete_file"}


def test_pending_fs_interrupt_extrait_la_charge_utile():
    snap = SimpleNamespace(
        tasks=(
            SimpleNamespace(
                interrupts=(
                    SimpleNamespace(value={"type": "fs", "op": "write", "args": {"path": "a.txt"}}),
                )
            ),
        )
    )
    assert _pending_fs_interrupt(snap) == {"op": "write", "args": {"path": "a.txt"}}


def test_pending_fs_interrupt_none_hors_fs():
    assert _pending_fs_interrupt(SimpleNamespace(tasks=())) is None
    snap = SimpleNamespace(tasks=(SimpleNamespace(interrupts=(SimpleNamespace(value={"x": 1}),)),))
    assert _pending_fs_interrupt(snap) is None


# --- Test d'intégration : graphe réel + modèle factice appelant un outil fichier ---


class _StructuredFake:
    """Sortie structurée du triage : jamais de clarification (va droit à l'agent)."""

    def invoke(self, _messages):
        return SimpleNamespace(needs_clarification=False, questions=[])


class _FakeToolModel:
    """Modèle factice : renvoie une suite de réponses prédéfinies à chaque `invoke`."""

    def __init__(self, responses):
        self._responses = responses
        self._i = 0

    def with_structured_output(self, _schema):
        return _StructuredFake()

    def bind_tools(self, _tools):
        return self

    def invoke(self, _messages):
        resp = self._responses[self._i]
        self._i += 1
        return resp


@pytest.mark.asyncio
async def test_outil_fichier_interrompt_puis_reprend(monkeypatch):
    from langgraph.checkpoint.memory import MemorySaver

    fake = _FakeToolModel(
        [
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "name": "write_file",
                        "args": {"path": "a.txt", "content": "bonjour"},
                        "id": "call_1",
                        "type": "tool_call",
                    }
                ],
            ),
            AIMessage(content="C'est fait."),
        ]
    )
    monkeypatch.setattr(nodes, "get_chat_model_for", lambda config=None: fake)
    graphmod.set_graph(graphmod.build_graph_with(MemorySaver()))
    try:
        # 1er tour : l'agent demande une écriture → le graphe s'interrompt.
        out1 = await _collect(stream_agent("crée a.txt", thread_id="t-fs"))
        requests = [e for e in out1 if e["type"] == "tool_request"]
        assert len(requests) == 1
        assert requests[0]["op"] == "write"
        assert requests[0]["args"] == {"path": "a.txt", "content": "bonjour"}

        # Reprise avec le résultat du client → la boucle se termine.
        out2 = await _collect(resume_agent("Écrit a.txt (7 o).", thread_id="t-fs"))
        text = "".join(e["text"] for e in out2 if e["type"] == "delta")
        assert "C'est fait." in text
    finally:
        graphmod.set_graph(None)
