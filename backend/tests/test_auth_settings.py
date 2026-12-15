from architecto.core.config.auth import AuthSettings


def test_defaults_are_dev_safe() -> None:
    """Par défaut l'auth est désactivée (dev/tests) et pointe sur le Keycloak local."""
    s = AuthSettings()
    assert s.enabled is False
    assert s.corp_realm == "architecto-corp"
    assert s.manager_realm == "architecto-manager"
    assert s.api_audience == "architecto-api"


def test_issuers_and_jwks_are_derived() -> None:
    """Les URLs issuer/JWKS sont dérivées du base_url + realm (rien en dur)."""
    s = AuthSettings(keycloak_base_url="http://kc:8080")
    assert s.corp_issuer == "http://kc:8080/realms/architecto-corp"
    assert s.manager_issuer == "http://kc:8080/realms/architecto-manager"
    assert s.corp_jwks_uri == (
        "http://kc:8080/realms/architecto-corp/protocol/openid-connect/certs"
    )
    assert s.manager_jwks_uri == (
        "http://kc:8080/realms/architecto-manager/protocol/openid-connect/certs"
    )


def test_base_url_trailing_slash_is_normalised() -> None:
    """Un slash final sur le base_url ne doit pas produire `//realms`."""
    s = AuthSettings(keycloak_base_url="http://kc:8080/")
    assert s.corp_issuer == "http://kc:8080/realms/architecto-corp"
    assert "//realms" not in s.corp_issuer


def test_admin_api_targets_corp_realm() -> None:
    s = AuthSettings(keycloak_base_url="http://kc:8080", corp_realm="r")
    assert s.corp_admin_api == "http://kc:8080/admin/realms/r"


def test_env_override(monkeypatch) -> None:
    """Les champs se surchargent par l'environnement avec le préfixe AUTH_."""
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("AUTH_CORP_REALM", "acme-corp")
    monkeypatch.setenv("AUTH_ADMIN_SA_CLIENT_SECRET", "s3cr3t")
    s = AuthSettings()
    assert s.enabled is True
    assert s.corp_realm == "acme-corp"
    # Le secret est un SecretStr : non révélé par repr, lisible via get_secret_value.
    assert "s3cr3t" not in repr(s)
    assert s.admin_sa_client_secret.get_secret_value() == "s3cr3t"
