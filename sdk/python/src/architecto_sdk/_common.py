from __future__ import annotations

from collections.abc import Mapping

import httpx

from architecto_sdk.errors import ArchitectoAPIError

DEFAULT_BASE_URL = "http://localhost:8000"
DEFAULT_API_PREFIX = "/api/v1"
DEFAULT_TIMEOUT = 60.0
DEFAULT_MAX_RETRIES = 2


def _build_headers(
    headers: Mapping[str, str] | None, token: str | None
) -> dict[str, str]:
    """Fusionne les en-têtes fournis avec un éventuel Bearer.

    `token` (paramètre dédié) a priorité sur un `Authorization` passé via
    `headers`, pour que l'auth voulue ne soit jamais écrasée par mégarde.
    """
    merged = dict(headers or {})
    if token:
        merged["Authorization"] = f"Bearer {token}"
    return merged


def raise_for_status(response: httpx.Response) -> None:
    """Lève ArchitectoAPIError si la réponse a un statut >= 400."""
    if response.status_code < 400:
        return
    try:
        body: object = response.json()
    except ValueError:
        body = response.text
    if isinstance(body, dict) and "detail" in body:
        message = str(body["detail"])
    else:
        message = response.reason_phrase or "Erreur API"
    raise ArchitectoAPIError(response.status_code, message, body=body)
