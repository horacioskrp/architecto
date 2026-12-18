"""Tests de l'ingestion de connaissances côté admin (routeur management).

L'ingestor réel (DB/pgvector) est remplacé par un faux : on vérifie la résolution
du scope, l'org_id effectif passé à l'ingestion, et l'audit.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_management_service import FakeAuditStore, FakeGrantStore, FakeOrgStore

from architecto.core.config import settings
from architecto.features.identity import GLOBAL_SCOPE
from architecto.features.identity.ports import get_token_verifier
from architecto.features.management import knowledge_router as kr
from architecto.features.management.service import ManagementService, get_management_service


class _NoopVerifier:
    async def verify(self, token: str, *, realm: str):  # pragma: no cover — auth off
        return {}


class _FakeSummary:
    processed = 1
    skipped_unchanged = 0
    skipped_empty = 0
    chunks = 3


class _FakeIngestor:
    """Capture l'org_id et l'auteur reçus, sans toucher la base."""

    def __init__(self) -> None:
        self.last_org_id: str | None = None
        self.last_ingested_by: str | None = None

    def ingest_documents(self, docs, *, org_id: str, ingested_by: str | None = None):
        self.last_org_id = org_id
        self.last_ingested_by = ingested_by
        return _FakeSummary()


@pytest.fixture
def ctx(monkeypatch):
    orgs = FakeOrgStore()
    svc = ManagementService(orgs, FakeGrantStore(orgs), FakeAuditStore())
    svc.create_org(actor_sub="seed", slug="acme", name="ACME")  # une team existante

    ingestor = _FakeIngestor()
    monkeypatch.setattr(kr, "_make_ingestor", lambda: ingestor)
    # Ces tests portent sur le chemin **synchrone** (ingestor factice, pas de DB).
    monkeypatch.setattr(settings.knowledge, "async_ingest", False)

    app = FastAPI()
    app.include_router(kr.router)
    app.dependency_overrides[get_token_verifier] = _NoopVerifier
    app.dependency_overrides[get_management_service] = lambda: svc
    return TestClient(app), svc, ingestor


def _ingest(client: TestClient, scope: str):
    return client.post(
        "/management/knowledge/ingest",
        files={"files": ("doc.md", b"# Titre\ncontenu", "text/markdown")},
        data={"scope": scope},
    )


def test_ingest_global_vise_le_scope_entreprise(ctx):
    client, _svc, ingestor = ctx
    res = _ingest(client, "global")
    assert res.status_code == 200
    assert res.json()["chunks"] == 3
    assert ingestor.last_org_id == GLOBAL_SCOPE


def test_ingest_team_vise_le_slug(ctx):
    client, _svc, ingestor = ctx
    res = _ingest(client, "acme")
    assert res.status_code == 200
    assert ingestor.last_org_id == "acme"


def test_ingest_capture_l_auteur(ctx):
    client, _svc, ingestor = ctx
    _ingest(client, "global")
    assert ingestor.last_ingested_by == "dev-admin"  # repli dev (auth off)


def test_edit_sans_titre_ni_portee_est_400(ctx):
    client, _svc, _ingestor = ctx
    res = client.patch("/management/knowledge/sources?source=doc.md&scope=global", json={})
    assert res.status_code == 400


def test_ingest_team_inconnue_est_404(ctx):
    client, _svc, ingestor = ctx
    res = _ingest(client, "ghost")
    assert res.status_code == 404
    assert ingestor.last_org_id is None  # jamais ingéré


def test_ingest_journalise_l_audit(ctx):
    client, svc, _ingestor = ctx
    _ingest(client, "global")
    events = svc.list_audit()
    assert events[0].action == "knowledge.ingest"
    assert events[0].target == GLOBAL_SCOPE
