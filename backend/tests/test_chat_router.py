import inspect
import json

import pytest

from architecto.features.chat.ports import get_chat_agent
from architecto.features.chat.router import _NO_VISION_MSG, chat_stream
from architecto.features.chat.schemas import ChatRequest
from architecto.features.identity import CurrentUser
from architecto.main import app

_USER = CurrentUser(sub="u", realm="corp", roles=(), email=None, org_id="org-x")


class _FakeResolver:
    """MembershipResolver de test : aucun rattachement de team."""

    def team_slugs(self, subject_sub: str) -> list[str]:
        return []


class _FakeModelService:
    """ModelCatalogService de test : résout toujours un modèle par défaut."""

    def resolve(self, requested: str | None) -> tuple[str, str]:
        return ("anthropic", "claude-sonnet-5")


def test_le_provider_chat_agent_est_une_factory_parameterless():
    """Régression : la dépendance `get_chat_agent` injectée au composition root
    doit être une factory *sans paramètres*.

    Enregistrer la classe `GraphChatAgent` (Protocol concret sans `__init__`,
    donc porteuse du `__init__(self, *args, **kwargs)` de `Protocol`) faisait voir
    ce `*args/**kwargs` à FastAPI, qui le prenait pour des query params requis →
    422 sur `/chat` et `/chat/stream`. Non détecté par les autres tests car ils
    surchargent `get_chat_agent` par un faux agent propre.
    """
    provider = app.dependency_overrides[get_chat_agent]
    bogus = [
        p.name
        for p in inspect.signature(provider).parameters.values()
        if p.kind in (p.VAR_POSITIONAL, p.VAR_KEYWORD)
    ]
    assert not bogus, (
        f"le provider de get_chat_agent expose {bogus} ; FastAPI en ferait des "
        "query params requis (422)"
    )


async def _collect_sse(response) -> list[dict]:
    """Décode les évènements JSON d'un flux SSE (StreamingResponse)."""
    events: list[dict] = []
    async for raw in response.body_iterator:
        chunk = raw.decode() if isinstance(raw, bytes) else raw
        for line in chunk.splitlines():
            if line.startswith("data: "):
                events.append(json.loads(line[len("data: ") :]))
    return events


class _BoomAgent:
    """Faux ChatAgent dont le flux échoue, pour vérifier le confinement d'erreur."""

    def __init__(self, secret: str) -> None:
        self._secret = secret

    async def run(self, *_a: str) -> str:  # pragma: no cover — non utilisé ici
        return ""

    async def stream(self, *_a: str):
        raise RuntimeError(self._secret)
        yield  # pragma: no cover — fait de stream un async generator


@pytest.mark.asyncio
async def test_stream_ne_fuit_pas_le_detail_de_l_erreur(caplog):
    secret = "connexion postgres://user:motdepasse@interne:5432 refusée"

    response = await chat_stream(
        ChatRequest(message="salut", thread_id="t42", project="p"),
        agent=_BoomAgent(secret),
        user=_USER,
        resolver=_FakeResolver(),
        models=_FakeModelService(),
    )
    with caplog.at_level("ERROR"):
        events = await _collect_sse(response)

    # Le client ne reçoit qu'un message générique, sans le détail interne.
    assert events == [
        {"type": "error", "message": "Une erreur interne est survenue pendant la génération."}
    ]
    assert secret not in json.dumps(events, ensure_ascii=False)

    # Le détail complet est bien tracé côté serveur.
    assert any(secret in rec.getMessage() or secret in str(rec.exc_info) for rec in caplog.records)


class _VisionModelService:
    """ModelCatalogService de test : vision pilotée par le constructeur."""

    def __init__(self, vision: bool) -> None:
        self._vision = vision

    def resolve(self, requested: str | None) -> tuple[str, str]:
        return ("anthropic", "claude-sonnet-5-6")

    def is_vision(self, provider: str, model_id: str) -> bool:
        return self._vision


class _OkAgent:
    """Faux ChatAgent dont le flux émet un delta ; trace s'il a été consommé."""

    def __init__(self) -> None:
        self.streamed = False

    async def run(self, *_a, **_k) -> str:  # pragma: no cover — non utilisé ici
        return "ok"

    async def stream(self, *_a, **_k):
        self.streamed = True
        yield {"type": "delta", "text": "hi"}


@pytest.mark.asyncio
async def test_stream_refuse_image_sur_modele_non_vision():
    """Garde-fou : image + modèle non-vision → erreur claire, agent jamais appelé."""
    agent = _OkAgent()
    response = await chat_stream(
        ChatRequest(message="décris", images=["data:image/png;base64,AAAA"]),
        agent=agent,
        user=_USER,
        resolver=_FakeResolver(),
        models=_VisionModelService(vision=False),
    )
    events = await _collect_sse(response)
    assert events == [{"type": "error", "message": _NO_VISION_MSG}]
    assert agent.streamed is False


@pytest.mark.asyncio
async def test_stream_accepte_image_sur_modele_vision():
    """Un modèle vision laisse passer les images jusqu'à l'agent."""
    agent = _OkAgent()
    response = await chat_stream(
        ChatRequest(message="décris", images=["data:image/png;base64,AAAA"]),
        agent=agent,
        user=_USER,
        resolver=_FakeResolver(),
        models=_VisionModelService(vision=True),
    )
    events = await _collect_sse(response)
    assert agent.streamed is True
    assert {"type": "delta", "text": "hi"} in events
