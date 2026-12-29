"""Résolution **dynamique** d'un modèle de chat (provider + id choisis par requête).

Complète le `get_chat_model()` legacy (modèle unique figé) : construit à la demande
le modèle d'un couple `(provider, model_id)` en réutilisant les adaptateurs
existants (`core/llm/providers/*`) et la **clé du provider** résolue depuis
l'environnement (`settings.provider_keys`, repli legacy `settings.llm`).

Le choix du modèle voyage dans `config["configurable"]["model"]` (= "provider:model_id",
injecté serveur sur le chemin chat) et est lu par les nœuds de l'agent et les outils
via `get_chat_model_for(config)`. Aucune clé ni accès base dans le graphe.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import TYPE_CHECKING

from pydantic import SecretStr

from architecto.core.config import settings
from architecto.core.llm.catalog import CHAT_PROVIDERS
from architecto.core.llm.registry import _CHAT, _build, get_chat_model

if TYPE_CHECKING:
    from langchain_core.language_models import BaseChatModel


@dataclass(frozen=True)
class _ChatSpec:
    """Spec transitoire passée aux adaptateurs (duck-type de `ChatModelSettings`).

    Les adaptateurs ne lisent que ces attributs ; on évite ainsi de reconstruire
    une `ChatModelSettings` (relecture d'environnement) à chaque modèle.
    """

    provider: str
    model: str
    api_key: SecretStr
    base_url: str | None
    temperature: float
    max_tokens: int | None
    timeout: int


def key_for(provider: str) -> SecretStr:
    """Clé API d'un provider (par-provider, repli sur la clé legacy par défaut)."""
    explicit = settings.provider_keys.key_for(provider)
    if explicit.get_secret_value():
        return explicit
    if settings.llm.provider == provider and settings.llm.api_key.get_secret_value():
        return settings.llm.api_key
    return SecretStr("")


def base_url_for(provider: str) -> str | None:
    """Base URL optionnelle d'un provider (repli sur la config legacy par défaut)."""
    explicit = settings.provider_keys.base_url_for(provider)
    if explicit:
        return explicit
    if settings.llm.provider == provider:
        return settings.llm.base_url
    return None


def provider_is_configured(provider: str) -> bool:
    """Un provider est configuré dès que sa clé API est présente."""
    return bool(key_for(provider).get_secret_value())


def configured_providers() -> list[str]:
    """Providers de chat réellement configurés (clé présente), dans l'ordre catalogue."""
    return [p for p in CHAT_PROVIDERS if provider_is_configured(p)]


@lru_cache(maxsize=32)
def resolve_chat_model(provider: str, model_id: str) -> BaseChatModel:
    """Construit (et mémoïse) le modèle de chat d'un couple `(provider, model_id)`.

    Réutilise l'adaptateur enregistré du provider ; la clé/base_url proviennent de
    l'environnement, les paramètres d'inférence (temperature/max_tokens/timeout)
    sont hérités de `settings.llm`.
    """
    adapter = _CHAT.get(provider)
    if adapter is None:
        raise ValueError(f"Provider chat inconnu : {provider!r}. Disponibles : {sorted(_CHAT)}")
    spec = _ChatSpec(
        provider=provider,
        model=model_id,
        api_key=key_for(provider),
        base_url=base_url_for(provider),
        temperature=settings.llm.temperature,
        max_tokens=settings.llm.max_tokens,
        timeout=settings.llm.timeout,
    )
    return _build(adapter, spec, provider)


def parse_model(raw: object) -> tuple[str, str] | None:
    """Décompose une clé `"provider:model_id"` en couple, ou `None` si invalide."""
    if not isinstance(raw, str) or ":" not in raw:
        return None
    provider, _, model_id = raw.partition(":")
    provider, model_id = provider.strip(), model_id.strip()
    if not provider or not model_id:
        return None
    return provider, model_id


def _model_from_config(config: object | None) -> tuple[str, str] | None:
    if not isinstance(config, dict):
        return None
    configurable = config.get("configurable")
    if not isinstance(configurable, dict):
        return None
    return parse_model(configurable.get("model"))


def get_chat_model_for(config: object | None) -> BaseChatModel:
    """Modèle de chat à utiliser pour un appel, d'après la config du run.

    Lit `config["configurable"]["model"]` (= "provider:model_id", injecté serveur
    sur le chemin chat). Absent/invalide → modèle par défaut legacy
    (`get_chat_model()`), pour que la CLI et les tests marchent sans configuration.
    """
    resolved = _model_from_config(config)
    if resolved is not None:
        provider, model_id = resolved
        return resolve_chat_model(provider, model_id)
    return get_chat_model()
