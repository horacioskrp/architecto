"""Tests du helper `knowledge_read_scopes` (scopes de lecture RAG multi-team)."""

from __future__ import annotations

from architecto.features.identity import CurrentUser, knowledge_read_scopes


class _Resolver:
    def __init__(self, slugs: list[str]) -> None:
        self._slugs = slugs

    def team_slugs(self, subject_sub: str) -> list[str]:
        return self._slugs


def _user(org_id: str | None = "org-x", sub: str = "u") -> CurrentUser:
    return CurrentUser(sub=sub, realm="corp", roles=(), email=None, org_id=org_id)


def test_inclut_org_global_et_toutes_les_teams():
    scopes = knowledge_read_scopes(_user("org-x"), _Resolver(["team-a", "team-b"]))
    assert scopes == ["org-x", "__all__", "team-a", "team-b"]


def test_sans_team_retombe_sur_org_et_global():
    assert knowledge_read_scopes(_user("org-x"), _Resolver([])) == ["org-x", "__all__"]


def test_deduplique_en_preservant_l_ordre():
    # org = un slug de team, et global renvoyé aussi par le resolver → pas de doublon.
    scopes = knowledge_read_scopes(_user("team-a"), _Resolver(["team-a", "team-b", "__all__"]))
    assert scopes == ["team-a", "__all__", "team-b"]


def test_org_absent_utilise_le_tenant_defaut():
    assert knowledge_read_scopes(_user(None), _Resolver([])) == ["default", "__all__"]
