// Service d'authentification (singleton) : pilote le flux PKCE navigateur et
// détient le jeton EN MÉMOIRE. `client.ts` et le `AuthProvider` l'utilisent.
// Le detail d'erreur (corps Keycloak) reste confiné ici.
import { config } from "@/config";
import i18n from "@/i18n";

import {
  type TokenResponse,
  type TokenSet,
  authorizationCodeBody,
  buildAuthUrl,
  claimsFromAccessToken,
  endpoints,
  isValid,
  refreshTokenBody,
  rolesFromAccessToken,
  tokenSetFromResponse,
} from "./oidc";
import { challengeFor, createVerifier, randomState } from "./pkce";

const SS_KEY = "architecto.manager.pkce";
/** Statut de la dernière Application Initiated Action (lu puis purgé par la page profil). */
const SS_ACTION_STATUS = "architecto.manager.kc_action_status";
/** Action AIA demandée, mémorisée avant la redirection pour l'apparier au statut. */
const SS_ACTION_PENDING = "architecto.manager.kc_action_pending";

// Jeton en mémoire uniquement (pas de persistance disque) : un rechargement
// complet nécessite une reconnexion (cookie SSO Keycloak -> rapide).
let tokens: TokenSet | null = null;

export interface AuthState {
  enabled: boolean;
  authenticated: boolean;
  roles: string[];
  /** Identité décodée du token (null en dev auth désactivée). */
  username: string | null;
  name: string | null;
  email: string | null;
}

/** Action Keycloak initiée par l'app (changement de mot de passe, 2FA TOTP). */
export type AccountAction = "UPDATE_PASSWORD" | "CONFIGURE_TOTP";

function redirectUri(): string {
  return `${window.location.origin}/`;
}

/** État courant dérivé du jeton (auth désactivée -> toujours « authentifié »). */
export function currentState(): AuthState {
  const authenticated = !config.authEnabled || isValid(tokens, Date.now());
  const roles = tokens ? rolesFromAccessToken(tokens.accessToken) : [];
  const claims = tokens
    ? claimsFromAccessToken(tokens.accessToken)
    : { username: null, name: null, email: null };
  return { enabled: config.authEnabled, authenticated, roles, ...claims };
}

/**
 * Démarre le flux : redirige vers Keycloak (le retour est géré au chargement).
 * `kcAction` déclenche une Application Initiated Action (ex. UPDATE_PASSWORD).
 */
export async function beginLogin(kcAction?: AccountAction): Promise<void> {
  const verifier = createVerifier();
  const challenge = await challengeFor(verifier);
  const state = randomState();
  sessionStorage.setItem(SS_KEY, JSON.stringify({ verifier, state }));
  if (kcAction) sessionStorage.setItem(SS_ACTION_PENDING, kcAction);
  window.location.assign(
    buildAuthUrl({
      authorization: endpoints(config).authorization,
      clientId: config.clientId,
      redirectUri: redirectUri(),
      challenge,
      state,
      scope: config.scope,
      kcAction,
    }),
  );
}

export interface ActionResult {
  action: AccountAction | null;
  status: string; // success | cancelled | error (selon Keycloak)
}

/** Résultat de la dernière AIA (action + statut), consommé une seule fois. */
export function takeActionStatus(): ActionResult | null {
  const status = sessionStorage.getItem(SS_ACTION_STATUS);
  const action = sessionStorage.getItem(SS_ACTION_PENDING) as AccountAction | null;
  if (!status) return null;
  sessionStorage.removeItem(SS_ACTION_STATUS);
  sessionStorage.removeItem(SS_ACTION_PENDING);
  return { action, status };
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
  // Retour d'une Application Initiated Action : on mémorise le statut pour la
  // page profil (toast), puis on poursuit l'échange de code normalement.
  const actionStatus = params.get("kc_action_status");
  if (actionStatus) sessionStorage.setItem(SS_ACTION_STATUS, actionStatus);
  const saved = JSON.parse(sessionStorage.getItem(SS_KEY) ?? "null") as {
    verifier: string;
    state: string;
  } | null;
  sessionStorage.removeItem(SS_KEY);

  if (error) {
    cleanUrl();
    throw new Error(i18n.t("apiErrors.loginRefused", { ns: "common", error }));
  }
  if (!code || !saved || saved.state !== state) {
    cleanUrl();
    throw new Error(i18n.t("apiErrors.invalidAuthResponse", { ns: "common" }));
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
