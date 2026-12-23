// Orchestration du flux Authorization Code + PKCE côté main process :
// serveur loopback éphémère, ouverture du navigateur système, échange de jetons.
// L'échange réseau a lieu ici (hors CSP du renderer) ; le renderer ne voit
// jamais Keycloak, seulement un access token relayé par IPC.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { type IpcMain, shell } from "electron";

import { challengeFor, createVerifier, randomState } from "./pkce";
import {
  type AuthConfig,
  type ProfileClaims,
  type TokenResponse,
  type TokenSet,
  authConfigFromEnv,
  authorizationCodeBody,
  buildAuthUrl,
  claimsFromToken,
  endpoints,
  isValid,
  logoutBody,
  parseCallback,
  refreshTokenBody,
  tokenSetFromResponse,
} from "./oidc";
import { SafeStorageTokenStore, type TokenStore } from "./storage";

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
}

/** Actions de compte initiées par l'app (Keycloak AIA). */
export type AccountAction = "UPDATE_PASSWORD" | "CONFIGURE_TOTP";

// Fenêtre maximale d'attente du retour navigateur (sécurité : on ne laisse pas
// un serveur loopback ouvert indéfiniment).
const LOGIN_TIMEOUT_MS = 300_000;

const CALLBACK_HTML =
  "<!doctype html><meta charset=utf-8><title>Architecto</title>" +
  "<body style=\"font-family:system-ui;padding:3rem;text-align:center\">" +
  "<h2>Connexion réussie</h2><p>Vous pouvez fermer cet onglet et revenir à Architecto.</p>";

export class AuthService {
  private readonly config: AuthConfig;
  private readonly store: TokenStore;
  private tokens: TokenSet | null = null;

  constructor(
    env: Record<string, string | undefined> = process.env,
    store: TokenStore = new SafeStorageTokenStore(),
  ) {
    this.config = authConfigFromEnv(env);
    this.store = store;
  }

  status(): AuthStatus {
    return { enabled: this.config.enabled, authenticated: isValid(this.tokens, Date.now()) };
  }

  /**
   * Restaure la session persistée au démarrage : charge les jetons chiffrés et,
   * si l'access token est périmé mais qu'un refresh token subsiste, tente un
   * rafraîchissement pour reconstituer une session utilisable (sinon l'app
   * afficherait l'écran de login malgré une session valide). Best-effort.
   */
  async restore(): Promise<void> {
    if (!this.config.enabled) return;
    const saved = this.store.load();
    if (!saved) return;
    this.tokens = saved;
    if (!isValid(this.tokens, Date.now()) && this.tokens.refreshToken) {
      try {
        await this.refresh(this.tokens.refreshToken, AbortSignal.timeout(8000));
      } catch {
        this.tokens = null; // refresh périmé / Keycloak muet -> reconnexion
        this.store.clear();
      }
    }
  }

  /** Access token valide (rafraîchi si nécessaire), ou `null` si non connecté. */
  async getToken(): Promise<string | null> {
    if (!this.config.enabled) return null;
    if (isValid(this.tokens, Date.now())) return this.tokens!.accessToken;
    if (this.tokens?.refreshToken) {
      try {
        await this.refresh(this.tokens.refreshToken);
        return this.tokens.accessToken;
      } catch {
        this.tokens = null; // refresh périmé -> reconnexion nécessaire
        this.store.clear();
      }
    }
    return null;
  }

  /** Déconnexion : révoque la session Keycloak (back-channel) et purge le local. */
  async logout(): Promise<AuthStatus> {
    const refreshToken = this.tokens?.refreshToken;
    this.tokens = null;
    this.store.clear();
    if (this.config.enabled && refreshToken) {
      try {
        await this.revokeSession(refreshToken);
      } catch {
        /* best-effort : la session locale est déjà effacée */
      }
    }
    return this.status();
  }

  private persist(): void {
    if (this.tokens) this.store.save(this.tokens);
  }

  private async revokeSession(refreshToken: string): Promise<void> {
    const res = await fetch(endpoints(this.config).endSession, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: logoutBody({ refreshToken, clientId: this.config.clientId }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Déconnexion Keycloak échouée : ${res.status}`);
  }

  /** Lance le flux PKCE : loopback + navigateur + échange de code. */
  async login(): Promise<AuthStatus> {
    if (!this.config.enabled) return this.status();
    return this.runAuthFlow();
  }

  /** Infos de profil (nom, email, identifiant) du porteur, ou `null`. */
  getProfile(): ProfileClaims | null {
    if (!isValid(this.tokens, Date.now())) return null;
    return claimsFromToken(this.tokens!.accessToken);
  }

  /**
   * Lance une action de compte Keycloak (AIA : mot de passe, TOTP) via le même
   * flux loopback, avec `kc_action`. Exige une session active ; rafraîchit les
   * jetons au retour (le token reflète l'action effectuée).
   */
  async startAccountAction(action: AccountAction): Promise<AuthStatus> {
    if (!this.config.enabled || !isValid(this.tokens, Date.now())) return this.status();
    return this.runAuthFlow(action);
  }

  /** Flux Authorization Code + PKCE, éventuellement porteur d'une AIA. */
  private async runAuthFlow(kcAction?: AccountAction): Promise<AuthStatus> {
    const verifier = createVerifier();
    const challenge = challengeFor(verifier);
    const state = randomState();
    const eps = endpoints(this.config);

    const { code, redirectUri, close } = await this.awaitCallback(
      eps.authorization,
      challenge,
      state,
      kcAction,
    );
    try {
      const resp = await this.exchange(
        eps.token,
        authorizationCodeBody({
          code,
          redirectUri,
          clientId: this.config.clientId,
          codeVerifier: verifier,
        }),
      );
      this.tokens = tokenSetFromResponse(resp, Date.now());
      this.persist();
    } finally {
      close();
    }
    return this.status();
  }

  private async refresh(refreshToken: string, signal?: AbortSignal): Promise<void> {
    const eps = endpoints(this.config);
    const resp = await this.exchange(
      eps.token,
      refreshTokenBody({ refreshToken, clientId: this.config.clientId }),
      signal,
    );
    this.tokens = tokenSetFromResponse(resp, Date.now());
    this.persist();
  }

  private async exchange(
    tokenEndpoint: string,
    body: string,
    signal?: AbortSignal,
  ): Promise<TokenResponse> {
    const res = await fetch(tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal,
    });
    if (!res.ok) {
      // Détail (corps d'erreur Keycloak) confiné ici ; non propagé au renderer.
      throw new Error(`Échange de jeton échoué : ${res.status}`);
    }
    return (await res.json()) as TokenResponse;
  }

  /**
   * Ouvre un serveur loopback 127.0.0.1:<port libre>, ouvre l'URL d'autorisation
   * dans le navigateur système, et résout avec le `code` reçu au callback.
   */
  private awaitCallback(
    authorization: string,
    challenge: string,
    state: string,
    kcAction?: AccountAction,
  ): Promise<{ code: string; redirectUri: string; close: () => void }> {
    return new Promise((resolve, reject) => {
      let redirectUri = "";
      const server = createServer((req, res) => {
        const parsed = parseCallback(req.url ?? "");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(CALLBACK_HTML);
        if (parsed.error) {
          fail(new Error(`Keycloak a refusé la connexion : ${parsed.error}`));
        } else if (parsed.state !== state) {
          fail(new Error("État OAuth invalide (anti-CSRF)."));
        } else if (parsed.code) {
          clearTimeout(timer);
          resolve({ code: parsed.code, redirectUri, close });
        }
      });

      const close = (): void => {
        server.close();
      };
      const fail = (err: Error): void => {
        clearTimeout(timer);
        close();
        reject(err);
      };
      const timer = setTimeout(
        () => fail(new Error("Délai de connexion dépassé.")),
        LOGIN_TIMEOUT_MS,
      );

      server.on("error", fail);
      // Port 0 : le système attribue un port libre ; on l'intègre au redirect_uri.
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address() as AddressInfo;
        redirectUri = `http://127.0.0.1:${port}/callback`;
        const url = buildAuthUrl({
          authorization,
          clientId: this.config.clientId,
          redirectUri,
          challenge,
          state,
          scope: this.config.scope,
          kcAction,
        });
        void shell.openExternal(url);
      });
    });
  }
}

/**
 * Câble les canaux IPC d'auth sur une instance de service.
 *
 * `ready` (promesse de `restore()`) garde `status`/`getToken` : le renderer
 * attend ainsi la restauration de session avant de décider d'afficher le login
 * ou de partir en requête — pas de clignotement login→app au démarrage.
 */
export function registerAuthIpc(
  ipcMain: IpcMain,
  service: AuthService,
  ready: Promise<unknown> = Promise.resolve(),
): void {
  ipcMain.handle("auth:status", async () => {
    await ready;
    return service.status();
  });
  ipcMain.handle("auth:login", () => service.login());
  ipcMain.handle("auth:logout", () => service.logout());
  ipcMain.handle("auth:getToken", async () => {
    await ready;
    return service.getToken();
  });
  ipcMain.handle("auth:getProfile", async () => {
    await ready;
    return service.getProfile();
  });
  ipcMain.handle("auth:startAccountAction", (_e, action: AccountAction) =>
    service.startAccountAction(action),
  );
}
