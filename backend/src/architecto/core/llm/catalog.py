"""Catalogue **curé** des modèles de chat par provider.

Liste de référence des modèles connus de chaque provider (libellé lisible + repère
« gratuit »). Sert de base à la console de configuration : l'admin active/désactive
ces modèles et peut en **ajouter des customs** (IDs libres), stockés en base.

Les IDs sont éditables dans le temps (les providers font évoluer leurs modèles) :
ce catalogue est une commodité, jamais une contrainte — l'ajout libre permet de
corriger ou compléter sans changement de code.

`local` est un provider d'embeddings uniquement → absent du catalogue de chat.
"""

from __future__ import annotations

from dataclasses import dataclass

# Providers de chat supportés (alignés sur `core/config/llm.ChatProvider`).
CHAT_PROVIDERS: tuple[str, ...] = ("anthropic", "openai", "google", "deepseek")

# Libellés d'affichage des providers.
PROVIDER_LABELS: dict[str, str] = {
    "anthropic": "Anthropic",
    "openai": "OpenAI",
    "google": "Google",
    "deepseek": "DeepSeek",
}


@dataclass(frozen=True)
class CatalogModel:
    """Un modèle connu d'un provider : id d'API, libellé, repères gratuit/vision.

    `vision=True` indique que le modèle accepte des images en entrée (multimodal) ;
    sert à activer la pièce jointe image côté app et à garder le garde-fou serveur
    (une image envoyée à un modèle non-vision est refusée avant l'appel provider).
    """

    provider: str
    model_id: str
    label: str
    free: bool = False
    vision: bool = False


#: Catalogue curé par provider (ordre = ordre d'affichage). IDs éditables.
CHAT_CATALOG: dict[str, tuple[CatalogModel, ...]] = {
    "anthropic": (
        CatalogModel("anthropic", "claude-opus-5-6", "Claude Opus 5.6", vision=True),
        CatalogModel("anthropic", "claude-sonnet-5-6", "Claude Sonnet 5.6", vision=True),
        CatalogModel("anthropic", "claude-haiku-5-5", "Claude Haiku 5.5", vision=True),
        CatalogModel("anthropic", "claude-fable-5-2", "Claude Fable 5.2", vision=True),
    ),
    "openai": (
        CatalogModel("openai", "gpt-4o", "GPT-4o", vision=True),
        CatalogModel("openai", "gpt-4o-mini", "GPT-4o mini", vision=True),
        CatalogModel("openai", "o4-mini", "o4-mini", vision=True),
    ),
    "google": (
        CatalogModel("google", "gemini-2.5-pro", "Gemini 2.5 Pro", vision=True),
        CatalogModel(
            "google", "gemini-2.5-flash", "Gemini 2.5 Flash", free=True, vision=True
        ),
    ),
    "deepseek": (
        CatalogModel("deepseek", "deepseek-chat", "DeepSeek Chat"),
        CatalogModel("deepseek", "deepseek-reasoner", "DeepSeek Reasoner"),
    ),
}


def catalog_for(provider: str) -> tuple[CatalogModel, ...]:
    """Modèles curés d'un provider (vide si provider hors catalogue chat)."""
    return CHAT_CATALOG.get(provider, ())


def catalog_model(provider: str, model_id: str) -> CatalogModel | None:
    """Entrée de catalogue d'un modèle donné, ou `None` s'il est custom/inconnu."""
    for model in CHAT_CATALOG.get(provider, ()):
        if model.model_id == model_id:
            return model
    return None
