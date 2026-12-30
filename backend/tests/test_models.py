"""Tests du ModelCatalogService avec un store en mémoire (sans base).

Le catalogue curé (`core/llm/catalog.py`) sert de base ; on contrôle les providers
« configurés » en monkeypatchant `provider_is_configured` dans le module service.
"""

from __future__ import annotations

import pytest

from architecto.features.models.ports import ModelRecord
from architecto.features.models.service import (
    ModelCatalogService,
    ModelExistsError,
    ModelNotFoundError,
    NotCustomError,
    ProviderNotConfiguredError,
)


class FakeRepo:
    def __init__(self) -> None:
        self.rows: dict[tuple[str, str], ModelRecord] = {}

    def list(self) -> list[ModelRecord]:
        return list(self.rows.values())

    def upsert(
        self,
        provider: str,
        model_id: str,
        *,
        enabled: bool | None = None,
        label: str | None = None,
        custom: bool | None = None,
        actor_sub: str = "",
    ) -> None:
        cur = self.rows.get((provider, model_id))
        self.rows[(provider, model_id)] = ModelRecord(
            provider=provider,
            model_id=model_id,
            label=label if label is not None else (cur.label if cur else None),
            enabled=enabled if enabled is not None else (cur.enabled if cur else False),
            is_default=cur.is_default if cur else False,
            custom=custom if custom is not None else (cur.custom if cur else False),
        )

    def delete(self, provider: str, model_id: str) -> None:
        self.rows.pop((provider, model_id), None)

    def set_default(self, provider: str, model_id: str, actor_sub: str) -> None:
        for key, rec in list(self.rows.items()):
            if rec.is_default:
                self.rows[key] = ModelRecord(**{**rec.__dict__, "is_default": False})
        cur = self.rows.get((provider, model_id))
        self.rows[(provider, model_id)] = ModelRecord(
            provider=provider,
            model_id=model_id,
            label=cur.label if cur else None,
            enabled=True,
            is_default=True,
            custom=cur.custom if cur else False,
        )

    def clear(self) -> None:
        self.rows.clear()


class FakeAudit:
    def __init__(self) -> None:
        self.events: list[dict] = []

    def record(self, *, actor_sub: str, action: str, target: str, realm: str, detail: str) -> None:
        self.events.append(
            {"actor": actor_sub, "action": action, "target": target, "realm": realm}
        )


@pytest.fixture
def all_configured(monkeypatch: pytest.MonkeyPatch):
    """Tous les providers de chat sont configurés (clé présente)."""
    monkeypatch.setattr(
        "architecto.features.models.service.provider_is_configured", lambda p: True
    )


@pytest.fixture
def only_anthropic(monkeypatch: pytest.MonkeyPatch):
    """Seul Anthropic est configuré."""
    monkeypatch.setattr(
        "architecto.features.models.service.provider_is_configured",
        lambda p: p == "anthropic",
    )


def _service(audit: FakeAudit | None = None) -> tuple[ModelCatalogService, FakeRepo]:
    repo = FakeRepo()
    return ModelCatalogService(repo, audit), repo


def test_admin_list_marks_configured_providers(only_anthropic):
    service, _ = _service()
    cat = service.admin_list()
    by_provider = {g.provider: g for g in cat.providers}
    assert by_provider["anthropic"].configured is True
    assert by_provider["openai"].configured is False
    # Les modèles du catalogue sont présents, désactivés par défaut.
    anthropic_ids = {m.model_id for m in by_provider["anthropic"].models}
    assert "claude-opus-5-6" in anthropic_ids
    assert all(not m.enabled for m in by_provider["anthropic"].models)


def test_set_enabled_requires_configured_provider(only_anthropic):
    service, repo = _service()
    with pytest.raises(ProviderNotConfiguredError):
        service.set_enabled("openai", "gpt-4o", True, "admin")
    assert repo.rows == {}


def test_set_enabled_unknown_model_rejected(all_configured):
    service, _ = _service()
    with pytest.raises(ModelNotFoundError):
        service.set_enabled("anthropic", "does-not-exist", True, "admin")


def test_enable_then_enabled_models_lists_it(all_configured):
    service, _ = _service()
    service.set_enabled("anthropic", "claude-opus-5-6", True, "admin")
    enabled = service.enabled_models()
    ids = {(m.provider, m.model_id) for m in enabled.models}
    assert ("anthropic", "claude-opus-5-6") in ids


def test_add_custom_then_remove(all_configured):
    audit = FakeAudit()
    service, repo = _service(audit)
    service.add_custom("anthropic", "claude-custom-x", "Custom X", "admin")
    assert repo.rows[("anthropic", "claude-custom-x")].enabled is True
    assert repo.rows[("anthropic", "claude-custom-x")].custom is True
    # Apparait comme custom dans la vue admin.
    cat = service.admin_list()
    anthropic = next(g for g in cat.providers if g.provider == "anthropic")
    custom = next(m for m in anthropic.models if m.model_id == "claude-custom-x")
    assert custom.custom is True and custom.label == "Custom X"
    # Retrait OK.
    service.remove_custom("anthropic", "claude-custom-x", "admin")
    assert ("anthropic", "claude-custom-x") not in repo.rows
    assert {e["action"] for e in audit.events} == {"model.add", "model.remove"}


def test_add_custom_duplicate_rejected(all_configured):
    service, _ = _service()
    # Un modèle du catalogue existe déjà → doublon.
    with pytest.raises(ModelExistsError):
        service.add_custom("anthropic", "claude-opus-5-6", None, "admin")


def test_remove_catalog_model_rejected(all_configured):
    service, _ = _service()
    service.set_enabled("anthropic", "claude-opus-5-6", True, "admin")
    # Un modèle du catalogue se désactive, ne se retire pas.
    with pytest.raises(NotCustomError):
        service.remove_custom("anthropic", "claude-opus-5-6", "admin")


def test_set_default_and_resolve(all_configured):
    service, _ = _service()
    service.set_enabled("anthropic", "claude-sonnet-5-6", True, "admin")
    service.set_default("anthropic", "claude-sonnet-5-6", "admin")
    assert service.effective_default() == ("anthropic", "claude-sonnet-5-6")
    # Un modèle demandé valide est respecté.
    service.set_enabled("anthropic", "claude-haiku-5-5", True, "admin")
    assert service.resolve("anthropic:claude-haiku-5-5") == ("anthropic", "claude-haiku-5-5")


def test_resolve_falls_back_to_default_when_invalid(all_configured):
    service, _ = _service()
    service.set_enabled("anthropic", "claude-opus-5-6", True, "admin")
    service.set_default("anthropic", "claude-opus-5-6", "admin")
    # Modèle non activé → défaut.
    assert service.resolve("anthropic:claude-haiku-5-5") == ("anthropic", "claude-opus-5-6")
    # Chaîne absurde → défaut.
    assert service.resolve("n'importe quoi") == ("anthropic", "claude-opus-5-6")
    assert service.resolve(None) == ("anthropic", "claude-opus-5-6")


def test_effective_default_falls_back_to_settings(all_configured):
    """Sans défaut en base, on retombe sur le modèle legacy (`settings.llm`)."""
    from architecto.core.config import settings

    service, _ = _service()
    assert service.effective_default() == (settings.llm.provider, settings.llm.model)


def test_resolve_ignores_unconfigured_provider(only_anthropic):
    service, repo = _service()
    # On force une ligne activée sur un provider non configuré (openai).
    repo.rows[("openai", "gpt-4o")] = ModelRecord(
        provider="openai",
        model_id="gpt-4o",
        label=None,
        enabled=True,
        is_default=False,
        custom=False,
    )
    # Le provider n'étant pas configuré, il n'est pas résolu → défaut.
    assert service.resolve("openai:gpt-4o") != ("openai", "gpt-4o")
    ids = {(m.provider, m.model_id) for m in service.enabled_models().models}
    assert ("openai", "gpt-4o") not in ids


# --- Résolution dynamique du modèle (core/llm/resolve) -----------------------


def test_parse_model_parsing():
    from architecto.core.llm import parse_model

    assert parse_model("anthropic:claude-opus-5-6") == ("anthropic", "claude-opus-5-6")
    assert parse_model("  openai : gpt-4o ") == ("openai", "gpt-4o")
    assert parse_model("sansdeuxpoints") is None
    assert parse_model("") is None
    assert parse_model(None) is None
    assert parse_model(":model") is None
    assert parse_model("provider:") is None


def test_get_chat_model_for_reads_config(monkeypatch: pytest.MonkeyPatch):
    from architecto.core.llm import resolve as resolve_mod

    calls: list[tuple[str, str]] = []
    monkeypatch.setattr(
        resolve_mod, "resolve_chat_model", lambda p, m: calls.append((p, m)) or "MODEL"
    )
    monkeypatch.setattr(resolve_mod, "get_chat_model", lambda: "DEFAULT")

    # Config portant un modèle → résolution dynamique.
    config = {"configurable": {"model": "openai:gpt-4o-mini"}}
    assert resolve_mod.get_chat_model_for(config) == "MODEL"
    assert calls == [("openai", "gpt-4o-mini")]

    # Config sans modèle → modèle par défaut legacy.
    assert resolve_mod.get_chat_model_for({"configurable": {}}) == "DEFAULT"
    assert resolve_mod.get_chat_model_for(None) == "DEFAULT"


def test_vision_flag_propagates_to_enabled_models(all_configured):
    """Le repère vision du catalogue remonte jusqu'au modèle activé (sélecteur app)."""
    service, _ = _service()
    service.set_enabled("anthropic", "claude-sonnet-5-6", True, "admin")
    service.set_enabled("deepseek", "deepseek-chat", True, "admin")
    by_key = {(m.provider, m.model_id): m for m in service.enabled_models().models}
    assert by_key[("anthropic", "claude-sonnet-5-6")].vision is True
    assert by_key[("deepseek", "deepseek-chat")].vision is False


def test_is_vision(all_configured):
    """`is_vision` reflète le catalogue ; un custom inconnu est non-vision (prudent)."""
    service, _ = _service()
    assert service.is_vision("anthropic", "claude-sonnet-5-6") is True
    assert service.is_vision("deepseek", "deepseek-chat") is False
    assert service.is_vision("anthropic", "claude-custom-x") is False
