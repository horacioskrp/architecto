from pydantic import SecretStr
from pydantic_settings import SettingsConfigDict

from architecto.core.config.base import SectionSettings


class AuthSettings(SectionSettings):
    """Authentification OIDC/Keycloak — préfixe `AUTH_`.

    Deux realms isolés : `corp` (utilisateurs de l'entreprise) et `manager`
    (administrateurs de la plateforme). Le backend valide les JWT des deux
    issuers. Les URLs issuer/JWKS ne sont jamais écrites en dur : elles sont
    dérivées du `keycloak_base_url` et du nom de realm.

    `enabled=false` par défaut : en dev et dans les tests, les dépendances
    renvoient un utilisateur de dev sans exiger de token (même logique opt-in
    que le rate limiting). On passe `AUTH_ENABLED=true` dès qu'un Keycloak est
    disponible.
    """

    model_config = SettingsConfigDict(env_prefix="AUTH_")

    enabled: bool = False

    # Keycloak + realms
    keycloak_base_url: str = "http://localhost:8080"
    corp_realm: str = "architecto-corp"
    manager_realm: str = "architecto-manager"

    # Audience attendue dans les tokens (mapper Keycloak), validée par le backend
    api_audience: str = "architecto-api"

    # Service-account confidentiel (realm corp) détenu par le backend pour piloter
    # l'Admin API Keycloak depuis la feature `management`. Jamais exposé au client.
    admin_sa_client_id: str = "architecto-admin-sa"
    admin_sa_client_secret: SecretStr = SecretStr("")

    # Service-account confidentiel (realm **manager**) pour administrer les rôles
    # du realm manager (console éditable). Optionnel : s'il n'est pas renseigné,
    # le realm manager reste en lecture seule (repli sur le catalogue builtin).
    manager_admin_sa_client_id: str = "architecto-manager-admin-sa"
    manager_admin_sa_client_secret: SecretStr = SecretStr("")

    def _realm_base(self, realm: str) -> str:
        """Racine OIDC d'un realm, sans slash final superflu."""
        return f"{self.keycloak_base_url.rstrip('/')}/realms/{realm}"

    def token_endpoint(self, realm: str) -> str:
        """Endpoint token OIDC d'un realm donné."""
        return f"{self._realm_base(realm)}/protocol/openid-connect/token"

    def admin_api(self, realm: str) -> str:
        """Base de l'Admin REST API pour administrer un realm donné."""
        return f"{self.keycloak_base_url.rstrip('/')}/admin/realms/{realm}"

    @property
    def manager_admin_configured(self) -> bool:
        """Vrai si un service-account manager est renseigné (realm éditable)."""
        return bool(self.manager_admin_sa_client_secret.get_secret_value())

    @property
    def corp_issuer(self) -> str:
        return self._realm_base(self.corp_realm)

    @property
    def manager_issuer(self) -> str:
        return self._realm_base(self.manager_realm)

    @property
    def corp_jwks_uri(self) -> str:
        return f"{self.corp_issuer}/protocol/openid-connect/certs"

    @property
    def manager_jwks_uri(self) -> str:
        return f"{self.manager_issuer}/protocol/openid-connect/certs"

    @property
    def corp_token_endpoint(self) -> str:
        return f"{self.corp_issuer}/protocol/openid-connect/token"

    @property
    def corp_admin_api(self) -> str:
        """Base de l'Admin REST API pour administrer le realm corp."""
        return f"{self.keycloak_base_url.rstrip('/')}/admin/realms/{self.corp_realm}"
