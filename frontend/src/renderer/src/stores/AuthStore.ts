import { makeAutoObservable, runInAction } from "mobx";

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
}

export interface AuthBridge {
  status(): Promise<AuthStatus>;
  login(): Promise<AuthStatus>;
  logout(): Promise<AuthStatus>;
  getToken(): Promise<string | null>;
}

/** Pont IPC exposé par le preload (absent hors Electron : tests, navigateur). */
export function authBridge(): AuthBridge | undefined {
  return (globalThis as { api?: { auth?: AuthBridge } }).api?.auth;
}

/**
 * État d'authentification du client. Source de vérité : le main process
 * (`auth:status`). Hors Electron (pas de pont), l'auth est considérée désactivée,
 * donc l'UI n'est jamais bloquée.
 */
export class AuthStore {
  enabled = false;
  authenticated = false;
  ready = false; // statut initial chargé
  busy = false; // login/logout en cours
  error: string | null = null;

  constructor() {
    makeAutoObservable(this);
  }

  /** L'UI doit-elle être masquée derrière l'écran de connexion ? */
  get blocked(): boolean {
    return this.ready && this.enabled && !this.authenticated;
  }

  private apply(status: AuthStatus): void {
    this.enabled = status.enabled;
    this.authenticated = status.authenticated;
  }

  async init(): Promise<void> {
    const bridge = authBridge();
    if (!bridge) {
      runInAction(() => {
        this.enabled = false;
        this.ready = true;
      });
      return;
    }
    try {
      const status = await bridge.status();
      runInAction(() => {
        this.apply(status);
        this.ready = true;
      });
    } catch {
      runInAction(() => {
        this.ready = true; // on n'empêche pas l'usage si le statut échoue
      });
    }
  }

  async login(): Promise<void> {
    const bridge = authBridge();
    if (!bridge) return;
    runInAction(() => {
      this.busy = true;
      this.error = null;
    });
    try {
      const status = await bridge.login();
      runInAction(() => this.apply(status));
    } catch {
      runInAction(() => {
        this.error = "La connexion a échoué. Réessayez.";
      });
    } finally {
      runInAction(() => {
        this.busy = false;
      });
    }
  }

  async logout(): Promise<void> {
    const bridge = authBridge();
    if (!bridge) return;
    const status = await bridge.logout();
    runInAction(() => this.apply(status));
  }

  /**
   * Signale une session expirée/révoquée (401 côté API) : on repasse
   * `authenticated` à faux pour que l'app affiche l'écran de connexion. Sans
   * effet si l'auth est désactivée (dev) — on ne bloque jamais une session dev.
   */
  markExpired(): void {
    if (!this.enabled) return;
    if (this.authenticated) this.authenticated = false;
  }
}
