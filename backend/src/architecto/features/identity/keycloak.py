from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import httpx
import jwt

from architecto.core.config import settings as default_settings
from architecto.core.config.auth import AuthSettings
from architecto.features.identity.ports import InvalidTokenError, Realm, TokenVerifier


class KeycloakTokenVerifier(TokenVerifier):
    """Vérifie les JWT Keycloak via les JWKS du realm (RS256).

    - résout issuer + JWKS selon le realm (`corp` / `manager`) ;
    - met les clés publiques en cache par URL JWKS ; sur `kid` inconnu, refetch une
      fois (rotation de clés) ;
    - valide signature, `iss`, `aud` (= `api_audience`) et `exp`.

    `transport` est injectable (ex. `httpx.MockTransport`) pour tester sans réseau,
    comme le SDK. Le cache est porté par l'instance : au composition root on injecte
    un singleton (voir `get_keycloak_verifier`).
    """

    def __init__(
        self,
        *,
        auth: AuthSettings | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._auth = auth or default_settings.auth
        self._transport = transport
        # jwks_uri -> { kid: jwk_dict }
        self._keys: dict[str, dict[str, dict[str, Any]]] = {}

    def _endpoints(self, realm: Realm) -> tuple[str, str]:
        """(issuer, jwks_uri) pour le realm demandé."""
        if realm == "corp":
            return self._auth.corp_issuer, self._auth.corp_jwks_uri
        if realm == "manager":
            return self._auth.manager_issuer, self._auth.manager_jwks_uri
        raise InvalidTokenError(f"Realm inconnu : {realm!r}")

    async def _fetch_keys(self, jwks_uri: str) -> dict[str, dict[str, Any]]:
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=10.0) as client:
                resp = await client.get(jwks_uri)
                resp.raise_for_status()
                payload = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise InvalidTokenError("JWKS indisponible") from exc
        keys = {k["kid"]: k for k in payload.get("keys", []) if "kid" in k}
        self._keys[jwks_uri] = keys
        return keys

    async def _signing_key(self, jwks_uri: str, kid: str) -> Any:
        keys = self._keys.get(jwks_uri)
        if keys is None or kid not in keys:
            # cache froid ou clé inconnue (rotation) → (re)charge une fois
            keys = await self._fetch_keys(jwks_uri)
        jwk = keys.get(kid)
        if jwk is None:
            raise InvalidTokenError("Clé de signature introuvable (kid)")
        return jwt.PyJWK.from_dict(jwk).key

    async def verify(self, token: str, *, realm: Realm) -> Mapping[str, Any]:
        issuer, jwks_uri = self._endpoints(realm)
        try:
            kid = jwt.get_unverified_header(token).get("kid")
        except jwt.PyJWTError as exc:
            raise InvalidTokenError("En-tête de token invalide") from exc
        if not kid:
            raise InvalidTokenError("Token sans kid")

        key = await self._signing_key(jwks_uri, kid)
        try:
            return jwt.decode(
                token,
                key,
                algorithms=["RS256"],
                audience=self._auth.api_audience,
                issuer=issuer,
                options={"require": ["exp", "iss", "aud"]},
            )
        except jwt.PyJWTError as exc:
            # détail (expiration, aud, iss…) confiné au serveur (SEC-4)
            raise InvalidTokenError("Token refusé") from exc
