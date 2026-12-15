"""Tests de KeycloakUserDirectory sans réseau (Admin API simulée via MockTransport)."""

from __future__ import annotations

import httpx
import pytest

from architecto.core.config.auth import AuthSettings
from architecto.features.management.keycloak_admin import (
    KeycloakUserDirectory,
    UserDirectoryError,
)

AUTH = AuthSettings(keycloak_base_url="http://kc.test", corp_realm="architecto-corp")


def _handler(calls: dict[str, int]):
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        method = request.method
        calls[f"{method} {path}"] = calls.get(f"{method} {path}", 0) + 1

        if path.endswith("/protocol/openid-connect/token"):
            return httpx.Response(200, json={"access_token": "adm-tok", "expires_in": 300})
        if method == "GET" and path.endswith("/users"):
            return httpx.Response(
                200,
                json=[
                    {"id": "u1", "username": "alice", "email": "a@x", "enabled": True},
                    {"id": "u2", "username": "bob", "email": None, "enabled": False},
                ],
            )
        if method == "POST" and path.endswith("/users"):
            return httpx.Response(
                201, headers={"Location": "http://kc.test/admin/realms/x/users/new-99"}
            )
        if method == "PUT" and "/users/" in path:
            return httpx.Response(204)
        if method == "GET" and "/roles/" in path:
            role = path.rsplit("/", 1)[-1]
            return httpx.Response(200, json={"id": "role-1", "name": role})
        if method == "POST" and path.endswith("/role-mappings/realm"):
            return httpx.Response(204)
        return httpx.Response(404)

    return httpx.MockTransport(handler)


def _directory(calls: dict[str, int] | None = None) -> KeycloakUserDirectory:
    return KeycloakUserDirectory(auth=AUTH, transport=_handler(calls if calls is not None else {}))


async def test_list_users_maps_records() -> None:
    users = await _directory().list_users()
    assert [u.username for u in users] == ["alice", "bob"]
    assert users[1].email is None
    assert users[1].enabled is False


async def test_create_user_extracts_id_from_location() -> None:
    user = await _directory().create_user(username="carol", email="c@x")
    assert user.id == "new-99"
    assert user.username == "carol"
    assert user.enabled is True


async def test_set_enabled_calls_put() -> None:
    calls: dict[str, int] = {}
    await _directory(calls).set_enabled("u1", False)
    assert any(k.startswith("PUT ") and "/users/u1" in k for k in calls)


async def test_assign_role_reads_then_maps() -> None:
    calls: dict[str, int] = {}
    await _directory(calls).assign_realm_role("u1", "copilot-user")
    assert any("/roles/copilot-user" in k for k in calls)
    assert any(k.endswith("/role-mappings/realm") for k in calls)


async def test_admin_token_is_cached_across_calls() -> None:
    calls: dict[str, int] = {}
    directory = _directory(calls)
    await directory.list_users()
    await directory.list_users()
    token_calls = sum(v for k, v in calls.items() if k.endswith("/token"))
    assert token_calls == 1  # un seul échange service-account


async def test_admin_api_error_is_wrapped() -> None:
    def down(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "t", "expires_in": 60})
        return httpx.Response(500)

    directory = KeycloakUserDirectory(auth=AUTH, transport=httpx.MockTransport(down))
    with pytest.raises(UserDirectoryError):
        await directory.list_users()


async def test_token_failure_is_wrapped() -> None:
    def down(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401)

    directory = KeycloakUserDirectory(auth=AUTH, transport=httpx.MockTransport(down))
    with pytest.raises(UserDirectoryError):
        await directory.list_users()
