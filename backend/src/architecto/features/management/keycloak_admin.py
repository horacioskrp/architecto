from __future__ import annotations

import asyncio
import time
from datetime import UTC, datetime

import httpx

from architecto.core.config import settings as default_settings
from architecto.core.config.auth import AuthSettings
from architecto.features.management.ports import UserDirectory, UserRecord

# Rôles techniques Keycloak à ne jamais exposer comme rôles « métier ».
_RESERVED_ROLES = frozenset({"offline_access", "uma_authorization"})


def _is_reserved_role(name: str) -> bool:
    return name in _RESERVED_ROLES or name.startswith("default-roles-")


def _iso_from_ms(ms: object) -> str | None:
    """Convertit un `createdTimestamp` Keycloak (epoch ms) en ISO 8601 UTC."""
    try:
        return datetime.fromtimestamp(int(ms) / 1000, tz=UTC).isoformat()
    except (TypeError, ValueError):
        return None


class UserDirectoryError(Exception):
    """Échec d'un appel à l'Admin API Keycloak (détail confiné au serveur)."""


class KeycloakUserDirectory(UserDirectory):
    """Annuaire corp adossé à l'Admin REST API Keycloak.

    S'authentifie en `client_credentials` avec le service-account confidentiel
    (détenu par le backend), met en cache le token admin jusqu'à son expiration.
    `transport` injectable (`httpx.MockTransport`) pour tester sans réseau.
    """

    def __init__(
        self,
        *,
        auth: AuthSettings | None = None,
        realm: str | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._auth = auth or default_settings.auth
        # Realm administré : corp par défaut (compat). Le client admin et les
        # endpoints token/Admin API sont choisis selon ce realm.
        self._realm = realm or self._auth.corp_realm
        self._is_manager = self._realm == self._auth.manager_realm
        self._transport = transport
        self._token: str | None = None
        self._token_expiry: float = 0.0

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=self._transport, timeout=10.0)

    @property
    def _client_id(self) -> str:
        return (
            self._auth.manager_admin_sa_client_id
            if self._is_manager
            else self._auth.admin_sa_client_id
        )

    @property
    def _client_secret(self) -> str:
        secret = (
            self._auth.manager_admin_sa_client_secret
            if self._is_manager
            else self._auth.admin_sa_client_secret
        )
        return secret.get_secret_value()

    async def _admin_token(self) -> str:
        if self._token is not None and time.monotonic() < self._token_expiry:
            return self._token
        data = {
            "grant_type": "client_credentials",
            "client_id": self._client_id,
            "client_secret": self._client_secret,
        }
        try:
            async with self._client() as client:
                resp = await client.post(self._auth.token_endpoint(self._realm), data=data)
                resp.raise_for_status()
                payload = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise UserDirectoryError("Authentification service-account échouée") from exc
        self._token = payload["access_token"]
        # marge de sécurité de 10 s avant l'expiration réelle
        self._token_expiry = time.monotonic() + max(0, int(payload.get("expires_in", 60)) - 10)
        return self._token

    async def _request(self, method: str, path: str, **kwargs) -> httpx.Response:
        token = await self._admin_token()
        url = f"{self._auth.admin_api(self._realm)}{path}"
        headers = {"Authorization": f"Bearer {token}"}
        try:
            async with self._client() as client:
                resp = await client.request(method, url, headers=headers, **kwargs)
                resp.raise_for_status()
                return resp
        except httpx.HTTPError as exc:
            raise UserDirectoryError(f"Admin API Keycloak : échec {method} {path}") from exc

    @staticmethod
    def _to_record(u: dict) -> UserRecord:
        return UserRecord(
            id=str(u.get("id", "")),
            username=u.get("username", ""),
            email=u.get("email"),
            enabled=bool(u.get("enabled", False)),
            created_at=_iso_from_ms(u.get("createdTimestamp")),
        )

    async def _realm_roles_of(self, user_id: str) -> list[str]:
        """Rôles realm attribués à un utilisateur (hors rôles techniques)."""
        try:
            resp = await self._request("GET", f"/users/{user_id}/role-mappings/realm")
        except UserDirectoryError:
            return []  # non bloquant : la liste reste utilisable sans les rôles
        return sorted(
            r["name"]
            for r in resp.json()
            if r.get("name") and not _is_reserved_role(r["name"])
        )

    async def list_users(self, max_results: int = 100) -> list[UserRecord]:
        resp = await self._request("GET", f"/users?max={max_results}")
        records = [self._to_record(u) for u in resp.json()]
        # Rôles résolus en parallèle (Keycloak n'a pas d'endpoint groupé).
        roles = await asyncio.gather(*(self._realm_roles_of(r.id) for r in records))
        for record, user_roles in zip(records, roles):
            record.roles = user_roles
        return records

    async def members_of_role(self, name: str, max_results: int = 200) -> list[UserRecord]:
        resp = await self._request("GET", f"/roles/{name}/users?max={max_results}")
        return [self._to_record(u) for u in resp.json()]

    async def create_user(self, *, username: str, email: str) -> UserRecord:
        body = {"username": username, "email": email, "enabled": True, "emailVerified": False}
        resp = await self._request("POST", "/users", json=body)
        # Keycloak renvoie 201 + l'id dans l'en-tête Location (.../users/{id}).
        location = resp.headers.get("Location", "")
        user_id = location.rstrip("/").rsplit("/", 1)[-1]
        return UserRecord(id=user_id, username=username, email=email, enabled=True)

    async def set_enabled(self, user_id: str, enabled: bool) -> None:
        await self._request("PUT", f"/users/{user_id}", json={"enabled": enabled})

    async def assign_realm_role(self, user_id: str, role: str) -> None:
        role_rep = (await self._request("GET", f"/roles/{role}")).json()
        await self._request(
            "POST",
            f"/users/{user_id}/role-mappings/realm",
            json=[{"id": role_rep["id"], "name": role_rep["name"]}],
        )

    async def list_realm_roles(self) -> list[tuple[str, str | None, list[str]]]:
        # briefRepresentation=false pour récupérer les attributs (dont `permissions`).
        resp = await self._request("GET", "/roles?briefRepresentation=false")
        out: list[tuple[str, str | None, list[str]]] = []
        for r in resp.json():
            attrs = r.get("attributes") or {}
            perms = attrs.get("permissions") or []
            out.append((r.get("name", ""), r.get("description"), [str(p) for p in perms]))
        return out

    async def create_realm_role(self, name: str, description: str | None = None) -> None:
        await self._request("POST", "/roles", json={"name": name, "description": description or ""})

    async def update_realm_role(
        self,
        name: str,
        *,
        new_name: str | None = None,
        description: str | None = None,
        permissions: list[str] | None = None,
    ) -> None:
        # Keycloak remplace la représentation entière : on la relit puis on patche.
        # Changer `name` dans le PUT renomme le rôle en place (l'id — donc les
        # attributions aux utilisateurs — est conservé).
        rep = (await self._request("GET", f"/roles/{name}")).json()
        if new_name is not None:
            rep["name"] = new_name
        if description is not None:
            rep["description"] = description
        if permissions is not None:
            attrs = dict(rep.get("attributes") or {})
            attrs["permissions"] = list(permissions)
            rep["attributes"] = attrs
        await self._request("PUT", f"/roles/{name}", json=rep)

    async def delete_realm_role(self, name: str) -> None:
        await self._request("DELETE", f"/roles/{name}")
