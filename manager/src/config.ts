// Configuration lue depuis l'environnement Vite (préfixe VITE_). Auth désactivée
// par défaut (opt-in), comme le backend : en dev sans Keycloak, la console
// fonctionne via le repli « dev-admin » du backend (AUTH_ENABLED=false).
export interface ManagerConfig {
  apiBaseUrl: string;
  authEnabled: boolean;
  keycloakUrl: string;
  realm: string;
  clientId: string;
  scope: string;
}

export const config: ManagerConfig = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000",
  authEnabled: (import.meta.env.VITE_AUTH_ENABLED ?? "false").toLowerCase() === "true",
  keycloakUrl: import.meta.env.VITE_KEYCLOAK_URL ?? "http://localhost:8080",
  realm: import.meta.env.VITE_MANAGER_REALM ?? "architecto-manager",
  clientId: import.meta.env.VITE_MANAGER_CLIENT_ID ?? "manager-web",
  scope: import.meta.env.VITE_AUTH_SCOPE ?? "openid profile email",
};
