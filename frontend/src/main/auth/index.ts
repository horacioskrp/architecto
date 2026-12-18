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
  type TokenResponse,
  type TokenSet,
  authConfigFromEnv,
  authorizationCodeBody,
  buildAuthUrl,
  endpoints,
  isValid,
  parseCallback,
  refreshTokenBody,
  tokenSetFromResponse,
} from "./oidc";

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
}

// Fenêtre maximale d'attente du retour navigateur (sécurité : on ne laisse pas
// un serveur loopback ouvert indéfiniment).
const LOGIN_TIMEOUT_MS = 300_000;

const CALLBACK_HTML =
  "<!doctype html><meta charset=utf-8><title>Architecto</title>" +
  "<body style=\"font-family:system-ui;padding:3rem;text-align:center\">" +
  "<h2>Connexion réussie</h2><p>Vous pouvez fermer cet onglet et revenir à Architecto.</p>";

export class AuthService {
  private readonly config: AuthConfig;
  private tokens: TokenSet | null = null;

  constructor(env: Record<string, string | undefined> = process.env) {
    this.config = authConfigFromEnv(env);
  }

  status(): AuthStatus {
    return { enabled: this.config.enabled, authenticated: isValid(this.tokens, Date.now()) };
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
      }
    }
    return null;
  }

  logout(): AuthStatus {
    this.tokens = null;
    return this.status();
  }

  /** Lance le flux PKCE : loopback + navigateur + échange de code. */
  async login(): Promise<AuthStatus> {
    if (!this.config.enabled) return this.status();
    const verifier = createVerifier();
    const challenge = challengeFor(verifier);
    const state = randomState();
    const eps = endpoints(this.config);

    const { code, redirectUri, close } = await this.awaitCallback(eps.authorization, challenge, state);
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
    } finally {
      close();
    }
    return this.status();
  }

  private async refresh(refreshToken: string): Promise<void> {
    const eps = endpoints(this.config);
    const resp = await this.exchange(
      eps.token,
      refreshTokenBody({ refreshToken, clientId: this.config.clientId }),
    );
    this.tokens = tokenSetFromResponse(resp, Date.now());
  }

  private async exchange(tokenEndpoint: string, body: string): Promise<TokenResponse> {
    const res = await fetch(tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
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
        });
        void shell.openExternal(url);
      });
    });
  }
}

/** Câble les canaux IPC d'auth sur une instance de service. */
export function registerAuthIpc(ipcMain: IpcMain, service: AuthService): void {
  ipcMain.handle("auth:status", () => service.status());
  ipcMain.handle("auth:login", () => service.login());
  ipcMain.handle("auth:logout", () => service.logout());
  ipcMain.handle("auth:getToken", () => service.getToken());
}
