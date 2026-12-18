from pydantic_settings import SettingsConfigDict

from architecto.core.config.base import SectionSettings


class QueueSettings(SectionSettings):
    """File de tâches (arq/Redis) — préfixe `QUEUE_`.

    Utilisée pour l'ingestion de connaissances en arrière-plan. Le worker et
    l'API partagent la même URL Redis. En dev/CI (`KNOWLEDGE_ASYNC_INGEST=false`)
    aucune connexion n'est ouverte.
    """

    model_config = SettingsConfigDict(env_prefix="QUEUE_")

    redis_url: str = "redis://localhost:6379"
