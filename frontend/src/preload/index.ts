import { contextBridge, ipcRenderer } from "electron";

/**
 * API minimale et typée exposée au renderer via contextBridge.
 * Point d'extension pour de futurs canaux IPC (réglages, fs restreint, etc.).
 * Ne jamais exposer Node ou ipcRenderer brut.
 */
interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
}

interface ProfileClaims {
  username: string | null;
  name: string | null;
  email: string | null;
}

type AccountAction = "UPDATE_PASSWORD" | "CONFIGURE_TOTP";

// Actions poussées par le main process (menu natif, deep-link).
type AppAction = { type: "new-conversation" };

const api = {
  platform: process.platform,
  // Actions du menu natif / deep-link relayées au renderer. Renvoie une fonction
  // de désinscription.
  onAppAction: (cb: (action: AppAction) => void): (() => void) => {
    const listener = (_event: unknown, action: AppAction): void => cb(action);
    ipcRenderer.on("app:action", listener);
    return () => ipcRenderer.removeListener("app:action", listener);
  },
  // Persistance durable des conversations, côté main process (voir main/index.ts).
  conversations: {
    load: (): Promise<unknown> => ipcRenderer.invoke("conversations:load"),
    save: (data: unknown): Promise<void> => ipcRenderer.invoke("conversations:save", data),
  },
  // Authentification OIDC/PKCE : le flux et les jetons vivent dans le main
  // process ; le renderer n'obtient qu'un statut et un access token.
  auth: {
    status: (): Promise<AuthStatus> => ipcRenderer.invoke("auth:status"),
    login: (): Promise<AuthStatus> => ipcRenderer.invoke("auth:login"),
    logout: (): Promise<AuthStatus> => ipcRenderer.invoke("auth:logout"),
    getToken: (): Promise<string | null> => ipcRenderer.invoke("auth:getToken"),
    getProfile: (): Promise<ProfileClaims | null> => ipcRenderer.invoke("auth:getProfile"),
    startAccountAction: (action: AccountAction): Promise<AuthStatus> =>
      ipcRenderer.invoke("auth:startAccountAction", action),
  },
};

export type Api = typeof api;

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld("api", api);
  } catch (error) {
    console.error(error);
  }
}
