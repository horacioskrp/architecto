"""Tests de KeycloakTokenVerifier sans réseau : JWKS servies via MockTransport,
tokens signés localement avec une paire RSA de test."""

from __future__ import annotations

import time

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from architecto.core.config.auth import AuthSettings
from architecto.features.identity.keycloak import KeycloakTokenVerifier
from architecto.features.identity.ports import InvalidTokenError

KID = "test-key-1"
AUTH = AuthSettings(keycloak_base_url="http://kc.test", api_audience="architecto-api")


def _keypair():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _jwks(private_key, kid: str = KID) -> dict:
    jwk = jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
    jwk.update({"kid": kid, "alg": "RS256", "use": "sig"})
    return {"keys": [jwk]}


def _transport(jwks: dict, counter: list[int] | None = None) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if counter is not None:
            counter[0] += 1
        if request.url.path.endswith("/protocol/openid-connect/certs"):
            return httpx.Response(200, json=jwks)
        return httpx.Response(404)

    return httpx.MockTransport(handler)


def _token(private_key, *, kid: str = KID, **overrides) -> str:
    claims = {
        "sub": "user-123",
        "iss": AUTH.corp_issuer,
        "aud": AUTH.api_audience,
        "exp": int(time.time()) + 300,
        "email": "u@acme.test",
        "realm_access": {"roles": ["copilot-user"]},
    }
    claims.update(overrides)
    return jwt.encode(claims, private_key, algorithm="RS256", headers={"kid": kid})


async def test_valid_token_returns_claims() -> None:
    key = _keypair()
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=_transport(_jwks(key)))
    claims = await verifier.verify(_token(key), realm="corp")
    assert claims["sub"] == "user-123"
    assert claims["realm_access"]["roles"] == ["copilot-user"]


async def test_wrong_audience_rejected() -> None:
    key = _keypair()
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=_transport(_jwks(key)))
    with pytest.raises(InvalidTokenError):
        await verifier.verify(_token(key, aud="autre-api"), realm="corp")


async def test_wrong_issuer_rejected() -> None:
    key = _keypair()
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=_transport(_jwks(key)))
    with pytest.raises(InvalidTokenError):
        await verifier.verify(_token(key, iss="http://evil"), realm="corp")


async def test_expired_token_rejected() -> None:
    key = _keypair()
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=_transport(_jwks(key)))
    with pytest.raises(InvalidTokenError):
        await verifier.verify(_token(key, exp=int(time.time()) - 10), realm="corp")


async def test_signature_from_other_key_rejected() -> None:
    serving, attacker = _keypair(), _keypair()
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=_transport(_jwks(serving)))
    # token signé par une autre clé mais annonçant le kid servi
    with pytest.raises(InvalidTokenError):
        await verifier.verify(_token(attacker), realm="corp")


async def test_unknown_kid_triggers_refetch() -> None:
    key = _keypair()
    counter = [0]
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=_transport(_jwks(key), counter))
    # cache amorcé « froid/périmé » (kid absent) → doit refetch les JWKS
    verifier._keys[AUTH.corp_jwks_uri] = {}
    claims = await verifier.verify(_token(key), realm="corp")
    assert claims["sub"] == "user-123"
    assert counter[0] == 1  # un seul refetch


async def test_jwks_unavailable_rejected() -> None:
    def down(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    key = _keypair()
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=httpx.MockTransport(down))
    with pytest.raises(InvalidTokenError):
        await verifier.verify(_token(key), realm="corp")


async def test_manager_realm_uses_manager_issuer() -> None:
    key = _keypair()
    verifier = KeycloakTokenVerifier(auth=AUTH, transport=_transport(_jwks(key)))
    token = _token(key, iss=AUTH.manager_issuer, realm_access={"roles": ["platform-admin"]})
    claims = await verifier.verify(token, realm="manager")
    assert claims["iss"] == AUTH.manager_issuer
