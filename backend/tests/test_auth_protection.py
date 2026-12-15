"""Mur d'authentification : avec AUTH_ENABLED=true, les endpoints corp exigent un
token ; /health reste ouvert (sondes). Le cloisonnement par organisation arrive
avec le modèle d'org (P3)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from architecto.core.config import settings
from architecto.main import app

PROTECTED = [
    ("GET", "/api/v1/knowledge/sources", None),
    ("GET", "/api/v1/memory/projects?project=demo", None),
    ("POST", "/api/v1/chat", {"message": "salut", "thread_id": "t1", "project": "p"}),
]


@pytest.fixture
def auth_on(monkeypatch) -> None:
    monkeypatch.setattr(settings.auth, "enabled", True)


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


@pytest.mark.parametrize(("method", "path", "body"), PROTECTED)
def test_protected_routes_require_token(
    client: TestClient, auth_on: None, method: str, path: str, body: dict | None
) -> None:
    res = client.request(method, path, json=body)
    assert res.status_code == 401
    assert res.headers.get("WWW-Authenticate") == "Bearer"


def test_health_stays_open_even_with_auth(client: TestClient, auth_on: None) -> None:
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
