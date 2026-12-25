import { makeAutoObservable, runInAction } from "mobx";

import i18n from "@/i18n";

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
}

export interface ProfileClaims {
  username: string | null;
  name: string | null;
  email: string | null;
}

export type AccountAction = "UPDATE_PASSWORD" | "CONFIGURE_TOTP";

export interface AuthBridge {
  status(): Promise<AuthStatus>;
  login(): Promise<AuthStatus>;
  logout(): Promise<AuthStatus>;
  getToken(): Promise<string | null>;
  getProfile(): Promise<ProfileClaims | null>;
  startAccountAction(action: AccountAction): Promise<AuthStatus>;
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
  profile: ProfileClaims | null = null;

  constructor() {
    makeAutoObservable(this);
  }

  /** Charge les infos de profil (nom/email) depuis le main process. Best-effort. */
  async loadProfile(): Promise<void> {
    const bridge = authBridge();
    if (!bridge?.getProfile) return;
    try {
      const profile = await bridge.getProfile();
      runInAction(() => {
        this.profile = profile;
      });
    } catch {
      /* pas de profil disponible */
    }
  }

  /** Lance une action de compte Keycloak (mot de passe, 2FA) via le main process. */
  async startAccountAction(action: AccountAction): Promise<void> {
    const bridge = authBridge();
    if (!bridge?.startAccountAction) return;
    const status = await bridge.startAccountAction(action);
    runInAction(() => this.apply(status));
    void this.loadProfile();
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
      if (status.authenticated) void this.loadProfile();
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
      if (status.authenticated) void this.loadProfile();
    } catch {
      runInAction(() => {
        this.error = i18n.t("auth:loginFailed");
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
    runInAction(() => {
      this.apply(status);
      this.profile = null;
    });
  }

  /**
   * Signale une session expirée/révoquée (401 côté API) : on repasse
   * `authenticated` à faux pour que l'app affiche l'écran de connexion. Sans
   * effet si l'auth est désactivée (dev) — on ne bloque jamais une session dev.
   */
  markExpired(): void {
    if (!this.enabled) return;
    if (this.authenticated) {
      this.authenticated = false;
      this.profile = null;
    }
  }
}
