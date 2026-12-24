"""Suivi de consommation de tokens : collecteur, agrégation, endpoint, câblage.

Stores remplacés par un faux en mémoire (aucune DB requise), même patron que les
autres tests du projet.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, LLMResult

from architecto.agent import chat_agent as chat_agent_module
from architecto.agent.chat_agent import GraphChatAgent
from architecto.agent.usage import UsageCollector
from architecto.features.identity.ports import get_token_verifier
from architecto.features.usage.ports import UsageEvent, UsageRecord
from architecto.features.usage.router import router as usage_router
from architecto.features.usage.service import UsageService, get_usage_service

# --- Faux repository en mémoire ---------------------------------------------


class FakeUsageRepository:
    def __init__(self) -> None:
        self.events: list[UsageEvent] = []
        self._records: list[UsageRecord] = []

    def record(self, event: UsageEvent) -> None:
        self.events.append(event)

    def seed(self, *records: UsageRecord) -> None:
        self._records.extend(records)

    def list_for_user(self, user_sub: str) -> list[UsageRecord]:
        return [r for r in self._records if r.user_sub == user_sub]

    def list_since(self, since: datetime | None) -> list[UsageRecord]:
        rows = [r for r in self._records if since is None or r.created_at >= since]
        return sorted(rows, key=lambda r: r.created_at, reverse=True)

    def clear(self) -> None:
        self.events.clear()
        self._records.clear()


class _BoomRepository(FakeUsageRepository):
    def record(self, event: UsageEvent) -> None:
        raise RuntimeError("DB indisponible")


def _record(**kw) -> UsageRecord:
    base = {
        "id": "1",
        "user_sub": "u1",
        "org_id": "org-x",
        "thread_id": "t",
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "model": "deepseek-chat",
        "created_at": datetime(2026, 12, 23, 10, 0, tzinfo=UTC),
    }
    base.update(kw)
    return UsageRecord(**base)


def _llm_result(input_tokens: int, output_tokens: int, model: str = "deepseek-chat") -> LLMResult:
    message = AIMessage(
        content="ok",
        usage_metadata={
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "total_tokens": input_tokens + output_tokens,
        },
        response_metadata={"model_name": model},
    )
    return LLMResult(
        generations=[[ChatGeneration(message=message)]],
        llm_output={"model_name": model},
    )


# --- Collecteur d'usage ------------------------------------------------------


def test_collector_capture_usage_metadata_par_appel() -> None:
    collector = UsageCollector()
    collector.on_llm_end(_llm_result(10, 4))
    collector.on_llm_end(_llm_result(20, 6))

    assert len(collector.calls) == 2
    first = collector.calls[0]
    assert (first.prompt_tokens, first.completion_tokens, first.total_tokens) == (10, 4, 14)
    assert first.model == "deepseek-chat"


def test_collector_repli_sur_llm_output() -> None:
    # Message sans usage_metadata -> on lit le repli llm_output["token_usage"].
    result = LLMResult(
        generations=[[ChatGeneration(message=AIMessage(content="ok"))]],
        llm_output={
            "model_name": "deepseek-chat",
            "token_usage": {"prompt_tokens": 8, "completion_tokens": 2, "total_tokens": 10},
        },
    )
    collector = UsageCollector()
    collector.on_llm_end(result)

    assert len(collector.calls) == 1
    assert collector.calls[0].total_tokens == 10
    assert collector.calls[0].model == "deepseek-chat"


def test_collector_ignore_appel_sans_usage() -> None:
    result = LLMResult(generations=[[ChatGeneration(message=AIMessage(content="ok"))]], llm_output={})
    collector = UsageCollector()
    collector.on_llm_end(result)
    assert collector.calls == []


# --- Agrégation (service) ----------------------------------------------------


def test_agregation_total_par_jour_par_modele() -> None:
    repo = FakeUsageRepository()
    repo.seed(
        _record(prompt_tokens=10, completion_tokens=5, total_tokens=15, model="deepseek-chat",
                created_at=datetime(2026, 12, 23, 9, 0, tzinfo=UTC)),
        _record(prompt_tokens=20, completion_tokens=10, total_tokens=30, model="deepseek-chat",
                created_at=datetime(2026, 12, 23, 18, 0, tzinfo=UTC)),
        _record(prompt_tokens=7, completion_tokens=3, total_tokens=10, model="deepseek-reasoner",
                created_at=datetime(2026, 12, 22, 12, 0, tzinfo=UTC)),
    )
    summary = UsageService(repo).user_usage("u1")

    assert (summary.prompt_tokens, summary.completion_tokens, summary.total_tokens) == (37, 18, 55)
    assert summary.calls == 3

    by_day = {b.key: b for b in summary.by_day}
    assert set(by_day) == {"2026-12-22", "2026-12-23"}
    assert by_day["2026-12-23"].total_tokens == 45
    assert by_day["2026-12-23"].calls == 2
    assert by_day["2026-12-22"].total_tokens == 10

    by_model = {b.key: b for b in summary.by_model}
    assert by_model["deepseek-chat"].total_tokens == 45
    assert by_model["deepseek-reasoner"].total_tokens == 10


def test_agregation_utilisateur_sans_usage() -> None:
    summary = UsageService(FakeUsageRepository()).user_usage("inconnu")
    assert summary.total_tokens == 0
    assert summary.calls == 0
    assert summary.by_day == []
    assert summary.by_model == []


# --- Agrégation plateforme (période + top consommateurs) ---------------------


def test_agregation_plateforme_fenetre_et_top_users() -> None:
    now = datetime.now(UTC)
    repo = FakeUsageRepository()
    repo.seed(
        _record(user_sub="alice", prompt_tokens=60, completion_tokens=40, total_tokens=100,
                created_at=now - timedelta(hours=1)),
        _record(user_sub="alice", prompt_tokens=30, completion_tokens=20, total_tokens=50,
                created_at=now - timedelta(hours=2)),
        _record(user_sub="bob", prompt_tokens=20, completion_tokens=10, total_tokens=30,
                created_at=now - timedelta(hours=3)),
        # Hors fenêtre 30 j : doit être exclu.
        _record(user_sub="carol", prompt_tokens=5, completion_tokens=5, total_tokens=10,
                model="deepseek-reasoner", created_at=now - timedelta(days=40)),
    )
    summary = UsageService(repo).platform_usage("month")

    assert summary.period == "month"
    assert summary.granularity == "day"
    assert summary.total_tokens == 180
    assert summary.calls == 3
    # Classement trié par total décroissant ; carol exclue de la fenêtre.
    assert [u.user_id for u in summary.top_users] == ["alice", "bob"]
    assert summary.top_users[0].total_tokens == 150
    by_model = {b.key: b for b in summary.by_model}
    assert set(by_model) == {"deepseek-chat"}
    assert by_model["deepseek-chat"].total_tokens == 180


def test_agregation_plateforme_jour_par_heure() -> None:
    now = datetime.now(UTC)
    repo = FakeUsageRepository()
    repo.seed(_record(user_sub="a", total_tokens=5, created_at=now - timedelta(minutes=10)))
    summary = UsageService(repo).platform_usage("day")

    assert summary.granularity == "hour"
    assert len(summary.by_time) == 1
    assert summary.by_time[0].key.endswith(":00")


def test_agregation_plateforme_periode_inconnue_repli_semaine() -> None:
    summary = UsageService(FakeUsageRepository()).platform_usage("n_importe_quoi")
    assert summary.period == "week"
    assert summary.total_tokens == 0
    assert summary.top_users == []
    assert summary.by_time == []


# --- Endpoint ----------------------------------------------------------------


class _NoopVerifier:
    async def verify(self, token: str, *, realm: str):  # pragma: no cover — auth off
        return {}


def _client(repo: FakeUsageRepository) -> TestClient:
    app = FastAPI()
    app.include_router(usage_router)
    app.dependency_overrides[get_token_verifier] = _NoopVerifier
    app.dependency_overrides[get_usage_service] = lambda: UsageService(repo)
    return TestClient(app)


def test_endpoint_usage_renvoie_total_et_decoupage() -> None:
    repo = FakeUsageRepository()
    repo.seed(
        _record(user_sub="abc", prompt_tokens=10, completion_tokens=5, total_tokens=15),
        _record(user_sub="abc", prompt_tokens=1, completion_tokens=1, total_tokens=2),
    )
    res = _client(repo).get("/management/users/abc/usage")
    assert res.status_code == 200
    body = res.json()
    assert body["user_id"] == "abc"
    assert body["total_tokens"] == 17
    assert body["calls"] == 2
    assert len(body["by_model"]) == 1
    assert body["by_model"][0]["key"] == "deepseek-chat"


def test_endpoint_usage_vide() -> None:
    res = _client(FakeUsageRepository()).get("/management/users/ghost/usage")
    assert res.status_code == 200
    assert res.json()["total_tokens"] == 0


def test_endpoint_platform_usage_total_et_top() -> None:
    now = datetime.now(UTC)
    repo = FakeUsageRepository()
    repo.seed(
        _record(user_sub="alice", total_tokens=100, created_at=now - timedelta(hours=1)),
        _record(user_sub="bob", total_tokens=40, created_at=now - timedelta(hours=2)),
    )
    res = _client(repo).get("/management/usage?period=week")
    assert res.status_code == 200
    body = res.json()
    assert body["period"] == "week"
    assert body["granularity"] == "day"
    assert body["total_tokens"] == 140
    assert body["top_users"][0]["user_id"] == "alice"
    assert body["top_users"][0]["total_tokens"] == 100


def test_endpoint_platform_usage_periode_invalide_422() -> None:
    res = _client(FakeUsageRepository()).get("/management/usage?period=year")
    assert res.status_code == 422


# --- Endpoint self-service corp (/me/usage) ---------------------------------


def _corp_client(repo: FakeUsageRepository) -> TestClient:
    """Client montant l'endpoint corp `/me/usage` (auth off -> utilisateur dev)."""
    from architecto.features.identity.router import router as identity_router

    app = FastAPI()
    app.include_router(identity_router)
    app.dependency_overrides[get_token_verifier] = _NoopVerifier
    app.dependency_overrides[get_usage_service] = lambda: UsageService(repo)
    return TestClient(app)


def test_endpoint_my_usage_impute_au_porteur() -> None:
    # Auth désactivée en test -> require_corp_user renvoie l'utilisateur dev (sub="dev-user").
    repo = FakeUsageRepository()
    repo.seed(
        _record(user_sub="dev-user", prompt_tokens=8, completion_tokens=2, total_tokens=10),
        _record(user_sub="autre", total_tokens=999),  # ne doit PAS être compté
    )
    res = _corp_client(repo).get("/me/usage")
    assert res.status_code == 200
    body = res.json()
    assert body["user_id"] == "dev-user"
    assert body["total_tokens"] == 10
    assert body["calls"] == 1


def test_endpoint_my_usage_vide() -> None:
    res = _corp_client(FakeUsageRepository()).get("/me/usage")
    assert res.status_code == 200
    assert res.json()["total_tokens"] == 0


# --- Câblage agent -> recorder ----------------------------------------------


@pytest.mark.asyncio
async def test_graph_chat_agent_enregistre_chaque_appel(monkeypatch) -> None:
    async def fake_run_agent(
        message, thread_id, project, org_id, knowledge_scopes, callbacks=None, workspace=""
    ):
        for cb in callbacks or []:
            cb.on_llm_end(_llm_result(12, 3))  # triage
            cb.on_llm_end(_llm_result(40, 20))  # agent
        return "réponse"

    monkeypatch.setattr(chat_agent_module, "run_agent", fake_run_agent)
    repo = FakeUsageRepository()
    agent = GraphChatAgent(recorder=repo)

    answer = await agent.run("salut", "thread-9", "proj", "org-x", ["org-x"], "user-7")

    assert answer == "réponse"
    assert len(repo.events) == 2
    assert {e.total_tokens for e in repo.events} == {15, 60}
    assert all(e.user_sub == "user-7" and e.org_id == "org-x" for e in repo.events)
    assert all(e.thread_id == "thread-9" for e in repo.events)


@pytest.mark.asyncio
async def test_enregistrement_best_effort_ne_casse_pas_le_chat(monkeypatch) -> None:
    async def fake_run_agent(
        message, thread_id, project, org_id, knowledge_scopes, callbacks=None, workspace=""
    ):
        for cb in callbacks or []:
            cb.on_llm_end(_llm_result(5, 5))
        return "toujours répondu"

    monkeypatch.setattr(chat_agent_module, "run_agent", fake_run_agent)
    agent = GraphChatAgent(recorder=_BoomRepository())

    # L'échec du repository est avalé : la réponse revient quand même.
    assert await agent.run("m", "t", "p", "org-x", [], "u1") == "toujours répondu"


@pytest.mark.asyncio
async def test_graph_chat_agent_sans_recorder_ne_fait_rien(monkeypatch) -> None:
    async def fake_run_agent(
        message, thread_id, project, org_id, knowledge_scopes, callbacks=None, workspace=""
    ):
        return "ok"

    monkeypatch.setattr(chat_agent_module, "run_agent", fake_run_agent)
    agent = GraphChatAgent(recorder=None)
    assert await agent.run("m", "t", "p", "org-x", [], "u1") == "ok"
