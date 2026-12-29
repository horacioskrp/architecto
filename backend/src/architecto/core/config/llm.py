from typing import Literal

from pydantic import SecretStr
from pydantic_settings import SettingsConfigDict

from architecto.core.config.base import SectionSettings

ChatProvider = Literal["anthropic", "openai", "google", "deepseek"]


class ChatModelSettings(SectionSettings):
    """Modèle de chat, agnostique du provider — préfixe `LLM_`.

    Le provider est résolu à l'exécution par l'adaptateur correspondant
    (voir `core/llm/`). `base_url` sert aux providers OpenAI-compatibles (DeepSeek,
    proxies, self-hosted).

    Ces valeurs décrivent le **modèle par défaut** (legacy) et les paramètres
    d'inférence partagés (temperature/max_tokens/timeout) hérités par tous les
    modèles résolus dynamiquement.
    """

    model_config = SettingsConfigDict(env_prefix="LLM_")

    provider: ChatProvider = "anthropic"
    model: str = "claude-sonnet-5"
    api_key: SecretStr = SecretStr("")
    base_url: str | None = None
    temperature: float = 0.2
    max_tokens: int | None = None
    timeout: int = 60


class ProviderKeysSettings(SectionSettings):
    """Clés API **par provider** — préfixe `LLM_` (ex. `LLM_ANTHROPIC_API_KEY`).

    Permet de configurer plusieurs providers simultanément (chacun sa clé), gérés
    par l'ops dans l'environnement. Un provider est « configuré » dès que sa clé
    est non vide. Les `*_base_url` sont optionnels (providers OpenAI-compatibles ou
    proxies). La clé unique legacy `LLM_API_KEY` (section `ChatModelSettings`) sert
    de repli pour le provider par défaut.
    """

    model_config = SettingsConfigDict(env_prefix="LLM_")

    anthropic_api_key: SecretStr = SecretStr("")
    openai_api_key: SecretStr = SecretStr("")
    google_api_key: SecretStr = SecretStr("")
    deepseek_api_key: SecretStr = SecretStr("")

    anthropic_base_url: str | None = None
    openai_base_url: str | None = None
    google_base_url: str | None = None
    deepseek_base_url: str | None = None

    def key_for(self, provider: str) -> SecretStr:
        """Clé API d'un provider (vide si non configurée)."""
        return {
            "anthropic": self.anthropic_api_key,
            "openai": self.openai_api_key,
            "google": self.google_api_key,
            "deepseek": self.deepseek_api_key,
        }.get(provider, SecretStr(""))

    def base_url_for(self, provider: str) -> str | None:
        """Base URL optionnelle d'un provider (proxy / OpenAI-compatible)."""
        return {
            "anthropic": self.anthropic_base_url,
            "openai": self.openai_base_url,
            "google": self.google_base_url,
            "deepseek": self.deepseek_base_url,
        }.get(provider)
