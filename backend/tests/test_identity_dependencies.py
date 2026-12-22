"""Tests des dépendances d'auth avec un TokenVerifier factice injecté."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from architecto.core.config import settings
from architecto.features.identity.dependencies import (
    require_corp_user,
    require_manager,
    require_permission,
)
from architecto.features.identity.ports import (
    CurrentUser,
    InvalidTokenError,
    Realm,
    get_token_verifier,
)


class StaticTokenVerifier:
    """Verifier de test : le token encode les rôles (et, après `#`, des permissions).

    Syntaxe : `"role1,role2#perm1,perm2"`. `"bad"` est refusé.
    """

    async def verify(self, token: str, *, realm: Realm) -> Mapping[str, Any]:
        if token == "bad":
            raise InvalidTokenError("token de test refusé")
        roles_part, _, perms_part = token.partition("#")
        roles = roles_part.split(",") if roles_part else []
        perms = perms_part.split(",") if perms_part else []
        return {
            "sub": f"{realm}-user",
            "email": "t@test",
            "realm_access": {"roles": roles},
            "permissions": perms,
        }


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

    @app.get("/perm")
    async def perm(
        user: CurrentUser = Depends(require_permission("teams:view")),  # noqa: B008
    ) -> dict:
        return {"sub": user.sub}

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


# --- require_permission : enforcement par permission ----------------------------


def test_permission_disabled_allows_dev_admin(client: TestClient) -> None:
    # auth off → dev-admin (platform-admin) a toutes les permissions manager
    assert client.get("/perm").status_code == 200


def test_permission_from_builtin_role_ok(client: TestClient, auth_on: None) -> None:
    # user-manager résout vers teams:view via le catalogue
    res = client.get("/perm", headers={"Authorization": "Bearer user-manager"})
    assert res.status_code == 200


def test_permission_missing_is_403(client: TestClient, auth_on: None) -> None:
    # auditor n'a que dashboard:view + audit:view, pas teams:view
    res = client.get("/perm", headers={"Authorization": "Bearer auditor"})
    assert res.status_code == 403


def test_permission_from_token_claim_ok(client: TestClient, auth_on: None) -> None:
    # rôle sans la perm, mais claim `permissions` l'apporte (mapper Keycloak)
    res = client.get("/perm", headers={"Authorization": "Bearer auditor#teams:view"})
    assert res.status_code == 200


def test_permission_alias_claim_ok(client: TestClient, auth_on: None) -> None:
    # ancienne clé `manage:teams` → aliasée vers teams:view
    res = client.get("/perm", headers={"Authorization": "Bearer auditor#manage:teams"})
    assert res.status_code == 200


# --- endpoint corp GET /me ------------------------------------------------------


@pytest.fixture
def me_client() -> TestClient:
    from architecto.features.identity.router import router as identity_router

    app = FastAPI()
    app.include_router(identity_router)
    app.dependency_overrides[get_token_verifier] = StaticTokenVerifier
    return TestClient(app)


def test_me_disabled_returns_dev_corp(me_client: TestClient) -> None:
    # auth off → dev corp user (copilot-user) → permissions corp complètes
    data = me_client.get("/me").json()
    assert data["realm"] == "corp"
    assert {"app:use", "chat:use", "knowledge:read", "memory:read"} <= set(data["permissions"])


def test_me_corp_user_ok(me_client: TestClient, auth_on: None) -> None:
    data = me_client.get("/me", headers={"Authorization": "Bearer copilot-user"}).json()
    assert "chat:use" in data["permissions"]


def test_me_without_app_use_is_403(me_client: TestClient, auth_on: None) -> None:
    res = me_client.get("/me", headers={"Authorization": "Bearer some-role"})
    assert res.status_code == 403
