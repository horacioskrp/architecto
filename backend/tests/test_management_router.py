"""Tests du routeur management via une app jouet (service sur stores en mémoire)."""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_management_service import (
    FakeAuditStore,
    FakeGrantStore,
    FakeOrgStore,
    FakeUserDirectory,
)

from architecto.core.config import settings
from architecto.features.identity.ports import get_token_verifier
from architecto.features.management.router import router as management_router
from architecto.features.management.service import ManagementService, get_management_service


class _NoopVerifier:
    async def verify(self, token: str, *, realm: str):  # pragma: no cover — auth off
        return {}


def _app_for(svc: ManagementService) -> TestClient:
    app = FastAPI()
    app.include_router(management_router)
    app.dependency_overrides[get_token_verifier] = _NoopVerifier
    app.dependency_overrides[get_management_service] = lambda: svc
    return TestClient(app)


@pytest.fixture
def client() -> TestClient:
    orgs = FakeOrgStore()
    svc = ManagementService(orgs, FakeGrantStore(orgs), FakeAuditStore())
    return _app_for(svc)


@pytest.fixture
def client_with_dir() -> TestClient:
    orgs = FakeOrgStore()
    svc = ManagementService(orgs, FakeGrantStore(orgs), FakeAuditStore(), FakeUserDirectory())
    return _app_for(svc)


def test_create_and_list_org(client: TestClient) -> None:
    res = client.post("/management/orgs", json={"slug": "acme", "name": "ACME"})
    assert res.status_code == 201
    assert res.json()["slug"] == "acme"

    listed = client.get("/management/orgs").json()["organizations"]
    assert [o["slug"] for o in listed] == ["acme"]


def test_duplicate_org_is_409(client: TestClient) -> None:
    client.post("/management/orgs", json={"slug": "acme", "name": "ACME"})
    res = client.post("/management/orgs", json={"slug": "acme", "name": "ACME 2"})
    assert res.status_code == 409


def test_grant_requires_existing_org(client: TestClient) -> None:
    res = client.post(
        "/management/grants",
        json={"org_slug": "ghost", "subject_sub": "u1", "role": "member"},
    )
    assert res.status_code == 404


def test_grant_and_list(client: TestClient) -> None:
    client.post("/management/orgs", json={"slug": "acme", "name": "ACME"})
    res = client.post(
        "/management/grants",
        json={"org_slug": "acme", "subject_sub": "u1", "role": "member"},
    )
    assert res.status_code == 201

    grants = client.get("/management/orgs/acme/grants").json()["grants"]
    assert grants[0]["subject_sub"] == "u1"


def test_audit_trail_records_actions(client: TestClient) -> None:
    client.post("/management/orgs", json={"slug": "acme", "name": "ACME"})
    client.post(
        "/management/grants",
        json={"org_slug": "acme", "subject_sub": "u1", "role": "member"},
    )
    events = client.get("/management/audit").json()["events"]
    actions = [e["action"] for e in events]
    assert actions == ["grant.create", "org.create"]  # plus récent d'abord
    assert all(e["actor_sub"] == "dev-admin" for e in events)  # repli dev (auth off)


def test_requires_auth_when_enabled(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(settings.auth, "enabled", True)
    res = client.get("/management/orgs")
    assert res.status_code == 401


# --- endpoints utilisateurs (annuaire injecté) ------------------------------


def test_list_users(client_with_dir: TestClient) -> None:
    users = client_with_dir.get("/management/users").json()["users"]
    assert users[0]["username"] == "alice"


def test_invite_user_and_audit(client_with_dir: TestClient) -> None:
    res = client_with_dir.post(
        "/management/users", json={"username": "carol", "email": "c@x"}
    )
    assert res.status_code == 201
    assert res.json()["username"] == "carol"
    actions = [e["action"] for e in client_with_dir.get("/management/audit").json()["events"]]
    assert "user.invite" in actions


def test_set_user_enabled(client_with_dir: TestClient) -> None:
    res = client_with_dir.patch("/management/users/u1", json={"enabled": False})
    assert res.status_code == 204


def test_assign_user_role(client_with_dir: TestClient) -> None:
    res = client_with_dir.post("/management/users/u1/roles", json={"role": "copilot-user"})
    assert res.status_code == 204


def test_users_unavailable_without_directory_is_503(client: TestClient) -> None:
    # service sans annuaire (fixture `client`) → 503
    assert client.get("/management/users").status_code == 503
