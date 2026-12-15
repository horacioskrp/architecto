"""Tests des dépendances d'auth avec un TokenVerifier factice injecté."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from architecto.core.config import settings
from architecto.features.identity.dependencies import require_corp_user, require_manager
from architecto.features.identity.ports import (
    CurrentUser,
    InvalidTokenError,
    Realm,
    get_token_verifier,
)


class StaticTokenVerifier:
    """Verifier de test : le token encode directement les rôles, `"bad"` est refusé."""

    async def verify(self, token: str, *, realm: Realm) -> Mapping[str, Any]:
        if token == "bad":
            raise InvalidTokenError("token de test refusé")
        roles = token.split(",") if token else []
        return {"sub": f"{realm}-user", "email": "t@test", "realm_access": {"roles": roles}}


@pytest.fixture
def client() -> TestClient:
    app = FastAPI()
    app.dependency_overrides[get_token_verifier] = StaticTokenVerifier

    @app.get("/corp")
    async def corp(user: CurrentUser = Depends(require_corp_user)) -> dict:  # noqa: B008
        return {"sub": user.sub, "roles": sorted(user.roles)}

    @app.get("/manager")
    async def manager(
        user: CurrentUser = Depends(require_manager("user-manager")),  # noqa: B008
    ) -> dict:
        return {"sub": user.sub, "roles": sorted(user.roles)}

    return TestClient(app)


@pytest.fixture
def auth_on(monkeypatch) -> None:
    monkeypatch.setattr(settings.auth, "enabled", True)


# --- auth désactivée (défaut) : bypass dev, pas de token requis -----------------


def test_disabled_corp_returns_dev_user(client: TestClient) -> None:
    res = client.get("/corp")
    assert res.status_code == 200
    assert res.json()["sub"] == "dev-user"


def test_disabled_manager_returns_dev_admin(client: TestClient) -> None:
    res = client.get("/manager")
    assert res.status_code == 200
    assert "user-manager" in res.json()["roles"]


# --- auth activée ---------------------------------------------------------------


def test_missing_bearer_is_401(client: TestClient, auth_on: None) -> None:
    assert client.get("/corp").status_code == 401


def test_invalid_token_is_401(client: TestClient, auth_on: None) -> None:
    res = client.get("/corp", headers={"Authorization": "Bearer bad"})
    assert res.status_code == 401


def test_corp_user_with_access_role_ok(client: TestClient, auth_on: None) -> None:
    res = client.get("/corp", headers={"Authorization": "Bearer copilot-user"})
    assert res.status_code == 200
    assert res.json()["sub"] == "corp-user"


def test_corp_user_without_access_role_is_403(client: TestClient, auth_on: None) -> None:
    res = client.get("/corp", headers={"Authorization": "Bearer some-other-role"})
    assert res.status_code == 403


def test_manager_with_required_role_ok(client: TestClient, auth_on: None) -> None:
    res = client.get("/manager", headers={"Authorization": "Bearer user-manager,auditor"})
    assert res.status_code == 200


def test_manager_without_required_role_is_403(client: TestClient, auth_on: None) -> None:
    res = client.get("/manager", headers={"Authorization": "Bearer auditor"})
    assert res.status_code == 403
