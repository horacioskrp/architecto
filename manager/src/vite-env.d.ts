/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_AUTH_ENABLED?: string;
  readonly VITE_KEYCLOAK_URL?: string;
  readonly VITE_MANAGER_REALM?: string;
  readonly VITE_MANAGER_CLIENT_ID?: string;
  readonly VITE_AUTH_SCOPE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
