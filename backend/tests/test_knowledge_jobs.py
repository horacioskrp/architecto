"""Tests de l'ingestion asynchrone : exécuteur de job (runner) + routeur.

Stores/queue/ingestor réels remplacés par des faux : aucun Redis ni DB requis.
"""

from __future__ import annotations

from typing import ClassVar

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_management_service import FakeAuditStore, FakeGrantStore, FakeOrgStore

from architecto.core.config import settings
from architecto.features.identity import GLOBAL_SCOPE
from architecto.features.identity.ports import get_token_verifier
from architecto.features.knowledge.ingestion.ingestor import IngestSummary
from architecto.features.knowledge.ingestion.jobs import (
    FAILED,
    PENDING,
    RUNNING,
    SUCCEEDED,
    JobRecord,
)
from architecto.features.knowledge.ingestion.queue import get_task_queue
from architecto.features.knowledge.ingestion.runner import execute_job
from architecto.features.management import knowledge_router as kr
from architecto.features.management.service import ManagementService, get_management_service

# --- Exécuteur (runner.execute_job) ----------------------------------------


def _job(**kw) -> JobRecord:
    base = {
        "id": 1, "org_id": GLOBAL_SCOPE, "status": "pending", "created_by": "dev-admin",
        "files": 1, "processed": 0, "skipped_unchanged": 0, "skipped_empty": 0, "chunks": 0,
        "rejected": [], "error": None, "created_at": None, "started_at": None,
        "finished_at": None,
    }
    base.update(kw)
    return JobRecord(**base)


class FakeJobStore:
    def __init__(self, job: JobRecord, files: list[tuple[str, bytes]]) -> None:
        self._job = job
        self._files = files
        self.running = False
        self.finished: dict | None = None

    def get(self, job_id: int) -> JobRecord | None:
        return self._job

    def mark_running(self, job_id: int) -> None:
        self.running = True

    def staged_files(self, job_id: int) -> list[tuple[str, bytes]]:
        return self._files

    def finish(self, job_id, *, status, summary=None, rejected=None, error=None) -> None:
        self.finished = {"status": status, "summary": summary, "rejected": rejected, "error": error}


class FakeIngestor:
    def __init__(self) -> None:
        self.calls: list[tuple] = []

    def ingest_documents(self, docs, *, org_id, ingested_by=None):
        self.calls.append((len(docs), org_id, ingested_by))
        return IngestSummary(processed=len(docs), skipped_unchanged=0, skipped_empty=0, chunks=len(docs))


def test_execute_job_ingere_les_fichiers_valides():
    store = FakeJobStore(_job(), [("a.md", b"# T\ncontenu")])
    ing = FakeIngestor()
    execute_job(store, ing, 1)
    assert store.running is True
    assert ing.calls == [(1, GLOBAL_SCOPE, "dev-admin")]
    assert store.finished["status"] == SUCCEEDED
    assert store.finished["summary"].processed == 1


def test_execute_job_rejette_les_fichiers_non_supportes():
    # .bin non supporté → rejeté ; le .md passe.
    store = FakeJobStore(_job(files=2), [("a.md", b"# T\nx"), ("b.bin", b"\x00\x01")])
    ing = FakeIngestor()
    execute_job(store, ing, 1)
    assert ing.calls[0][0] == 1  # un seul doc ingéré
    assert any("b.bin" in r for r in store.finished["rejected"])


def test_execute_job_conserve_les_rejets_de_creation():
    # Un fichier trop volumineux déjà rejeté à la création doit rester listé.
    store = FakeJobStore(_job(rejected=["gros.pdf (trop volumineux)"]), [("a.md", b"# T\nx")])
    execute_job(store, FakeIngestor(), 1)
    assert "gros.pdf (trop volumineux)" in store.finished["rejected"]


def test_execute_job_echec_est_consigne():
    class Boom(FakeIngestor):
        def ingest_documents(self, *a, **k):
            raise RuntimeError("embedding KO")

    store = FakeJobStore(_job(), [("a.md", b"# T\nx")])
    execute_job(store, Boom(), 1)
    assert store.finished["status"] == FAILED
    assert "embedding KO" in store.finished["error"]


# --- Routeur (chemins async / sync + endpoints jobs) -----------------------


class _NoopVerifier:
    async def verify(self, token: str, *, realm: str):  # pragma: no cover
        return {}


class _FakeQueue:
    def __init__(self) -> None:
        self.enqueued: list[int] = []

    async def enqueue_ingestion(self, job_id: int) -> None:
        self.enqueued.append(job_id)


class _RouterJobStore:
    """Faux store partagé par le routeur (création + lecture des jobs)."""

    _jobs: ClassVar[dict[int, JobRecord]] = {}
    _seq: ClassVar[int] = 0

    def create(self, *, org_id, created_by, files, rejected) -> int:
        type(self)._seq += 1
        jid = type(self)._seq
        type(self)._jobs[jid] = _job(
            id=jid, org_id=org_id, created_by=created_by, files=len(files), rejected=rejected
        )
        return jid

    def get(self, job_id):
        return type(self)._jobs.get(job_id)

    def list(self, *, org_id=None, limit=50):
        js = list(type(self)._jobs.values())
        return [j for j in js if org_id is None or j.org_id == org_id]


@pytest.fixture
def ctx(monkeypatch):
    _RouterJobStore._jobs = {}
    _RouterJobStore._seq = 0
    orgs = FakeOrgStore()
    svc = ManagementService(orgs, FakeGrantStore(orgs), FakeAuditStore())
    monkeypatch.setattr(kr, "SqlIngestionJobStore", _RouterJobStore)
    queue = _FakeQueue()

    app = FastAPI()
    app.include_router(kr.router)
    app.dependency_overrides[get_token_verifier] = _NoopVerifier
    app.dependency_overrides[get_management_service] = lambda: svc
    app.dependency_overrides[get_task_queue] = lambda: queue
    return TestClient(app), queue, svc


def _post(client):
    return client.post(
        "/management/knowledge/ingest",
        files={"files": ("doc.md", b"# Titre\ncontenu", "text/markdown")},
        data={"scope": "global"},
    )


def test_ingest_async_renvoie_202_et_enfile(ctx, monkeypatch):
    client, queue, svc = ctx
    monkeypatch.setattr(settings.knowledge, "async_ingest", True)
    res = _post(client)
    assert res.status_code == 202
    body = res.json()
    assert body["status"] == "pending"
    assert queue.enqueued == [body["job_id"]]
    # audit tracé à l'enfilement
    assert svc.list_audit()[0].action == "knowledge.ingest"


def test_ingest_sync_renvoie_200_bilan(ctx, monkeypatch):
    client, queue, _svc = ctx
    monkeypatch.setattr(settings.knowledge, "async_ingest", False)

    class _FakeIngestor:
        def ingest_documents(self, docs, *, org_id, ingested_by=None):
            return IngestSummary(processed=1, skipped_unchanged=0, skipped_empty=0, chunks=2)

    monkeypatch.setattr(kr, "_make_ingestor", lambda: _FakeIngestor())
    res = _post(client)
    assert res.status_code == 200
    assert res.json()["chunks"] == 2
    assert queue.enqueued == []  # aucun enfilement en mode sync


def test_jobs_liste_et_detail(ctx, monkeypatch):
    client, _queue, _svc = ctx
    monkeypatch.setattr(settings.knowledge, "async_ingest", True)
    job_id = _post(client).json()["job_id"]
    lst = client.get("/management/knowledge/ingest/jobs")
    assert lst.status_code == 200
    assert any(j["id"] == job_id for j in lst.json()["jobs"])
    detail = client.get(f"/management/knowledge/ingest/jobs/{job_id}")
    assert detail.status_code == 200
    assert detail.json()["scope"] == GLOBAL_SCOPE
    assert client.get("/management/knowledge/ingest/jobs/9999").status_code == 404


def test_jobs_statuts_exportes():
    # garde-fou : les constantes de statut existent
    assert {PENDING, RUNNING, SUCCEEDED, FAILED} == {"pending", "running", "succeeded", "failed"}
