from __future__ import annotations

from dataclasses import dataclass, field

from architecto.core.config import settings
from architecto.core.llm import parse_model, provider_is_configured
from architecto.core.llm.catalog import (
    CHAT_PROVIDERS,
    PROVIDER_LABELS,
    catalog_for,
    catalog_model,
)
from architecto.features.models.ports import AuditSink, ModelConfigRepository, ModelRecord

# Realm d'audit des changements de catalogue (console Manager).
_AUDIT_REALM = "architecto-manager"


class ModelError(Exception):
    """Erreur métier du catalogue de modèles (mappée en 4xx par le routeur)."""


class ProviderNotConfiguredError(ModelError):
    """Le provider n'a pas de clé API configurée (ou est inconnu)."""


class ModelNotFoundError(ModelError):
    """Modèle inconnu (ni au catalogue, ni override) : l'activer exige l'ajout."""


class ModelExistsError(ModelError):
    """Un modèle de même id existe déjà pour ce provider (catalogue ou custom)."""


class NotCustomError(ModelError):
    """Seuls les modèles custom peuvent être retirés (les autres se désactivent)."""


@dataclass(frozen=True)
class ModelItem:
    """Un modèle dans la vue admin : flags d'override + repère catalogue/custom."""

    provider: str
    model_id: str
    label: str
    enabled: bool
    is_default: bool
    custom: bool
    free: bool
    vision: bool = False


@dataclass(frozen=True)
class ProviderGroup:
    """Groupe de modèles d'un provider, avec son état de configuration (clé API)."""

    provider: str
    label: str
    configured: bool
    models: list[ModelItem] = field(default_factory=list)


@dataclass(frozen=True)
class AdminCatalog:
    """Vue d'administration : providers (catalogue + customs) + défaut effectif."""

    providers: list[ProviderGroup]
    default: str | None


@dataclass(frozen=True)
class EnabledModel:
    """Un modèle activé proposé à l'utilisateur (sélecteur Electron)."""

    provider: str
    model_id: str
    label: str
    free: bool
    is_default: bool
    vision: bool = False


@dataclass(frozen=True)
class EnabledModels:
    """Modèles activés + clé du défaut effectif (`"provider:model_id"`)."""

    models: list[EnabledModel]
    default: str | None


def _key(provider: str, model_id: str) -> str:
    return f"{provider}:{model_id}"


class ModelCatalogService:
    """Catalogue de modèles : fusion catalogue curé × overrides DB × providers configurés.

    - vue **admin** (`admin_list`) pour la console (activer/désactiver/défaut/custom) ;
    - vue **utilisateur** (`enabled_models`) pour le sélecteur de l'app ;
    - **résolution** (`resolve`) du modèle d'une requête chat → couple concret.

    `audit` est optionnel (journalise les écritures). Repli de robustesse : si aucun
    modèle n'est activé/défaut en base, le défaut effectif retombe sur `settings.llm`.
    """

    def __init__(self, repo: ModelConfigRepository, audit: AuditSink | None = None) -> None:
        self._repo = repo
        self._audit = audit

    # --- Lecture -------------------------------------------------------------

    def _overrides(self) -> dict[tuple[str, str], ModelRecord]:
        return {(r.provider, r.model_id): r for r in self._repo.list()}

    def admin_list(self) -> AdminCatalog:
        """Catalogue complet par provider (configurés et non), + défaut effectif."""
        overrides = self._overrides()
        default_p, default_m = self.effective_default()
        groups: list[ProviderGroup] = []
        for provider in CHAT_PROVIDERS:
            items: list[ModelItem] = []
            seen: set[str] = set()
            for cm in catalog_for(provider):
                ov = overrides.get((provider, cm.model_id))
                items.append(
                    ModelItem(
                        provider=provider,
                        model_id=cm.model_id,
                        label=(ov.label if ov and ov.label else cm.label),
                        enabled=bool(ov and ov.enabled),
                        is_default=bool(ov and ov.is_default),
                        custom=False,
                        free=cm.free,
                        vision=cm.vision,
                    )
                )
                seen.add(cm.model_id)
            # Overrides restants du provider = modèles custom (ou orphelins) : on les
            # expose en custom pour permettre leur retrait.
            for (prov, mid), ov in sorted(overrides.items()):
                if prov != provider or mid in seen:
                    continue
                items.append(
                    ModelItem(
                        provider=provider,
                        model_id=mid,
                        label=ov.label or mid,
                        enabled=ov.enabled,
                        is_default=ov.is_default,
                        custom=True,
                        free=False,
                        vision=False,
                    )
                )
            groups.append(
                ProviderGroup(
                    provider=provider,
                    label=PROVIDER_LABELS.get(provider, provider),
                    configured=provider_is_configured(provider),
                    models=items,
                )
            )
        return AdminCatalog(providers=groups, default=_key(default_p, default_m))

    def effective_default(self) -> tuple[str, str]:
        """Couple du modèle par défaut : défaut DB (activé + configuré), sinon legacy."""
        for (prov, mid), ov in self._overrides().items():
            if ov.is_default and ov.enabled and provider_is_configured(prov):
                return (prov, mid)
        return (settings.llm.provider, settings.llm.model)

    def enabled_models(self) -> EnabledModels:
        """Modèles activés des providers configurés + défaut effectif (sélecteur)."""
        overrides = self._overrides()
        default = self.effective_default()
        default_key = _key(*default)
        models: list[EnabledModel] = []
        seen: set[tuple[str, str]] = set()
        for (prov, mid), ov in sorted(overrides.items()):
            if not ov.enabled or not provider_is_configured(prov):
                continue
            cm = catalog_model(prov, mid)
            models.append(
                EnabledModel(
                    provider=prov,
                    model_id=mid,
                    label=ov.label or (cm.label if cm else mid),
                    free=cm.free if cm else False,
                    is_default=_key(prov, mid) == default_key,
                    vision=cm.vision if cm else False,
                )
            )
            seen.add((prov, mid))
        # Robustesse : garantir que le défaut effectif est sélectionnable, même si
        # aucune ligne n'est activée en base (base vierge → défaut legacy).
        if default not in seen and provider_is_configured(default[0]):
            cm = catalog_model(*default)
            models.insert(
                0,
                EnabledModel(
                    provider=default[0],
                    model_id=default[1],
                    label=cm.label if cm else default[1],
                    free=cm.free if cm else False,
                    is_default=True,
                    vision=cm.vision if cm else False,
                ),
            )
        return EnabledModels(models=models, default=default_key if models else None)

    def resolve(self, requested: str | None) -> tuple[str, str]:
        """Modèle concret pour une requête : le demandé s'il est valide, sinon le défaut.

        Valide = `"provider:model_id"` d'un modèle **activé** d'un provider configuré
        (ou le défaut effectif lui-même).
        """
        parsed = parse_model(requested)
        if parsed is not None:
            prov, mid = parsed
            if provider_is_configured(prov) and (
                self._is_enabled(prov, mid) or parsed == self.effective_default()
            ):
                return parsed
        return self.effective_default()

    def _is_enabled(self, provider: str, model_id: str) -> bool:
        ov = self._overrides().get((provider, model_id))
        return bool(ov and ov.enabled)

    def is_vision(self, provider: str, model_id: str) -> bool:
        """Le modèle accepte-t-il des images en entrée (d'après le catalogue curé) ?

        Les modèles custom (hors catalogue) sont considérés **non-vision** : garde-fou
        prudent tant que l'UI admin ne permet pas de marquer un custom comme vision.
        """
        cm = catalog_model(provider, model_id)
        return bool(cm and cm.vision)

    # --- Écriture ------------------------------------------------------------

    def set_enabled(self, provider: str, model_id: str, enabled: bool, actor_sub: str) -> None:
        """Active ou désactive un modèle (catalogue ou custom existant)."""
        self._require_configured(provider)
        known = catalog_model(provider, model_id) is not None or (
            provider,
            model_id,
        ) in self._overrides()
        if not known:
            raise ModelNotFoundError(f"Modèle inconnu : {_key(provider, model_id)}")
        self._repo.upsert(provider, model_id, enabled=enabled, actor_sub=actor_sub)
        self._log(actor_sub, "enable" if enabled else "disable", provider, model_id)

    def add_custom(
        self, provider: str, model_id: str, label: str | None, actor_sub: str
    ) -> None:
        """Ajoute un modèle custom (ID libre) à un provider configuré, activé d'emblée."""
        self._require_configured(provider)
        if catalog_model(provider, model_id) is not None or (
            provider,
            model_id,
        ) in self._overrides():
            raise ModelExistsError(f"Modèle déjà présent : {_key(provider, model_id)}")
        self._repo.upsert(
            provider, model_id, enabled=True, label=label, custom=True, actor_sub=actor_sub
        )
        self._log(actor_sub, "add", provider, model_id)

    def remove_custom(self, provider: str, model_id: str, actor_sub: str) -> None:
        """Retire un modèle custom (les modèles du catalogue se désactivent seulement)."""
        ov = self._overrides().get((provider, model_id))
        if ov is None or not ov.custom:
            raise NotCustomError(
                f"Seuls les modèles custom se retirent : {_key(provider, model_id)}"
            )
        self._repo.delete(provider, model_id)
        self._log(actor_sub, "remove", provider, model_id)

    def set_default(self, provider: str, model_id: str, actor_sub: str) -> None:
        """Désigne le modèle par défaut global (doit être connu et configuré)."""
        self._require_configured(provider)
        known = catalog_model(provider, model_id) is not None or (
            provider,
            model_id,
        ) in self._overrides()
        if not known:
            raise ModelNotFoundError(f"Modèle inconnu : {_key(provider, model_id)}")
        self._repo.set_default(provider, model_id, actor_sub)
        self._log(actor_sub, "default", provider, model_id)

    def _require_configured(self, provider: str) -> None:
        if not provider_is_configured(provider):
            raise ProviderNotConfiguredError(f"Provider non configuré : {provider!r}")

    def _log(self, actor_sub: str, action: str, provider: str, model_id: str) -> None:
        if self._audit is not None:
            self._audit.record(
                actor_sub=actor_sub,
                action=f"model.{action}",
                target=_key(provider, model_id),
                realm=_AUDIT_REALM,
                detail=f"modèle {action}",
            )


def get_model_service() -> ModelCatalogService:
    """Dépendance FastAPI — surchargée au composition root (`main.py`).

    Lève si aucun service n'est injecté (pas de repli silencieux), comme les
    autres ports du projet.
    """
    raise RuntimeError(
        "ModelCatalogService non injecté : définir app.dependency_overrides[get_model_service]"
    )
