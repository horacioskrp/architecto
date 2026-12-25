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

interface WorkspaceRec {
  root: string;
  trusted?: boolean;
  deny?: string[];
}
// Résultat structuré d'une opération fichier (jamais une exception IPC brute).
type WorkspaceOp = { ok: true; [k: string]: unknown } | { ok: false; error: string };

// Une entrée du journal d'activité fichier (opérations mutantes).
interface WorkspaceActivity {
  at: string;
  slug: string;
  op: "write" | "edit" | "delete";
  path: string;
  ok: boolean;
}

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
  // Espace de travail projet : le client est le SEUL à toucher le disque, confiné à
  // une racine autorisée par l'utilisateur. L'agent ne fait que demander ; le main
  // process vérifie chaque chemin contre la racine (voir desktop/workspace.ts).
  workspace: {
    choose: (slug: string): Promise<WorkspaceRec | null> =>
      ipcRenderer.invoke("workspace:choose", slug),
    get: (slug: string): Promise<WorkspaceRec | null> => ipcRenderer.invoke("workspace:get", slug),
    clear: (slug: string): Promise<void> => ipcRenderer.invoke("workspace:clear", slug),
    list: (slug: string, relDir = ""): Promise<WorkspaceOp> =>
      ipcRenderer.invoke("workspace:list", slug, relDir),
    read: (slug: string, relPath: string): Promise<WorkspaceOp> =>
      ipcRenderer.invoke("workspace:read", slug, relPath),
    write: (slug: string, relPath: string, content: string): Promise<WorkspaceOp> =>
      ipcRenderer.invoke("workspace:write", slug, relPath, content),
    edit: (
      slug: string,
      relPath: string,
      oldStr: string,
      newStr: string,
      replaceAll = false,
    ): Promise<WorkspaceOp> =>
      ipcRenderer.invoke("workspace:edit", slug, relPath, oldStr, newStr, replaceAll),
    delete: (slug: string, relPath: string): Promise<WorkspaceOp> =>
      ipcRenderer.invoke("workspace:delete", slug, relPath),
    trust: (slug: string, trusted: boolean): Promise<void> =>
      ipcRenderer.invoke("workspace:trust", slug, trusted),
    setDeny: (slug: string, deny: string[]): Promise<void> =>
      ipcRenderer.invoke("workspace:setDeny", slug, deny),
    activity: (max?: number): Promise<WorkspaceActivity[]> =>
      ipcRenderer.invoke("workspace:activity", max),
  },
  // Écriture de fichiers : l'utilisateur choisit l'emplacement via un dialogue natif
  // « Enregistrer sous… » côté main process. Aucune écriture silencieuse.
  fs: {
    saveFile: (opts: {
      suggestedName: string;
      content: string;
    }): Promise<{ saved: boolean; path?: string }> => ipcRenderer.invoke("fs:saveFile", opts),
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
