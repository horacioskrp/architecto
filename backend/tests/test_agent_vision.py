"""Construction multimodale du message et aplatissement texte pour le triage."""

from __future__ import annotations

from langchain_core.messages import HumanMessage

from architecto.agent.graph import _human_message
from architecto.agent.nodes import _text_only

_IMG = "data:image/png;base64,AAAA"


def test_human_message_text_only_stays_a_string():
    """Sans image : contenu = simple chaîne (comportement historique inchangé)."""
    msg = _human_message("bonjour", None)
    assert msg.content == "bonjour"


def test_human_message_with_images_is_multimodal():
    """Avec images : blocs text + image_url (data URLs), ordre texte d'abord."""
    msg = _human_message("décris", [_IMG, _IMG])
    assert isinstance(msg.content, list)
    assert msg.content[0] == {"type": "text", "text": "décris"}
    images = [b for b in msg.content if b.get("type") == "image_url"]
    assert len(images) == 2
    assert images[0]["image_url"]["url"] == _IMG


def test_text_only_strips_images_for_triage():
    """`_text_only` remplace un message multimodal par sa seule partie texte."""
    multimodal = _human_message("vois ça", [_IMG])
    plain = HumanMessage(content="déjà texte")
    out = _text_only([multimodal, plain])
    assert out[0].content == "vois ça"
    assert out[1].content == "déjà texte"
