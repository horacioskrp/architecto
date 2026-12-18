// Service d'authentification (singleton) : pilote le flux PKCE navigateur et
// détient le jeton EN MÉMOIRE. `client.ts` et le `AuthProvider` l'utilisent.
// Le detail d'erreur (corps Keycloak) reste confiné ici.
import { config } from "@/config";

import {
  type TokenResponse,
  type TokenSet,
  authorizationCodeBody,
  buildAuthUrl,
  endpoints,
  isValid,
  refreshTokenBody,
  rolesFromAccessToken,
  tokenSetFromResponse,
} from "./oidc";
import { challengeFor, createVerifier, randomState } from "./pkce";

const SS_KEY = "architecto.manager.pkce";

// Jeton en mémoire uniquement (pas de persistance disque) : un rechargement
// complet nécessite une reconnexion (cookie SSO Keycloak -> rapide).
let tokens: TokenSet | null = null;

export interface AuthState {
  enabled: boolean;
  authenticated: boolean;
  roles: string[];
}

function redirectUri(): string {
  return `${window.location.origin}/`;
}

/** État courant dérivé du jeton (auth désactivée -> toujours « authentifié »). */
export function currentState(): AuthState {
  const authenticated = !config.authEnabled || isValid(tokens, Date.now());
  const roles = tokens ? rolesFromAccessToken(tokens.accessToken) : [];
  return { enabled: config.authEnabled, authenticated, roles };
}

/** Démarre le flux : redirige vers Keycloak (le retour est géré au chargement). */
export async function beginLogin(): Promise<void> {
  const verifier = createVerifier();
  const challenge = await challengeFor(verifier);
  const state = randomState();
  sessionStorage.setItem(SS_KEY, JSON.stringify({ verifier, state }));
  window.location.assign(
    buildAuthUrl({
      authorization: endpoints(config).authorization,
      clientId: config.clientId,
      redirectUri: redirectUri(),
      challenge,
      state,
      scope: config.scope,
    }),
  );
}

/** Y a-t-il un retour d'autorisation (`code`/`error`) dans l'URL ? */
export function hasRedirectParams(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has("code") || params.has("error");
}

function cleanUrl(): void {
  window.history.replaceState({}, document.title, window.location.pathname);
}

/** Finalise le retour : valide l'`state`, échange le code, nettoie l'URL. */
export async function completeLogin(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");
  const saved = JSON.parse(sessionStorage.getItem(SS_KEY) ?? "null") as {
    verifier: string;
    state: string;
  } | null;
  sessionStorage.removeItem(SS_KEY);

  if (error) {
    cleanUrl();
    throw new Error(`Connexion refusée : ${error}`);
  }
  if (!code || !saved || saved.state !== state) {
    cleanUrl();
    throw new Error("Réponse d'authentification invalide.");
  }
  const resp = await exchange(
    authorizationCodeBody({
      code,
      redirectUri: redirectUri(),
      clientId: config.clientId,
      codeVerifier: saved.verifier,
    }),
  );
  tokens = tokenSetFromResponse(resp, Date.now());
  cleanUrl();
}

export function logout(): void {
  tokens = null;
}

/** Access token valide (rafraîchi au besoin), ou `null`. */
export async function getAccessToken(): Promise<string | null> {
  if (!config.authEnabled) return null;
  if (isValid(tokens, Date.now())) return tokens!.accessToken;
  if (tokens?.refreshToken) {
    try {
      const resp = await exchange(
        refreshTokenBody({ refreshToken: tokens.refreshToken, clientId: config.clientId }),
      );
      tokens = tokenSetFromResponse(resp, Date.now());
      return tokens.accessToken;
    } catch {
      tokens = null;
    }
  }
  return null;
}

async function exchange(body: string): Promise<TokenResponse> {
  const res = await fetch(endpoints(config).token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`Échange de jeton échoué : ${res.status}`);
  }
  return (await res.json()) as TokenResponse;
}
