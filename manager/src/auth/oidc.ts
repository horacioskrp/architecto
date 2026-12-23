// Logique OIDC pure (endpoints, URL d'autorisation, jetons) — sans réseau,
// pour être testable unitairement. Pendant navigateur de `main/auth/oidc.ts`.
import type { ManagerConfig } from "@/config";

export interface Endpoints {
  authorization: string;
  token: string;
  endSession: string;
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  /** Instant d'expiration (epoch ms), marge de sécurité déjà retranchée. */
  expiresAt: number;
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
}

const EXPIRY_MARGIN_S = 30;

/** Endpoints OIDC du realm, dérivés de la base (jamais codés en dur). */
export function endpoints(cfg: Pick<ManagerConfig, "keycloakUrl" | "realm">): Endpoints {
  const base = `${cfg.keycloakUrl.replace(/\/+$/, "")}/realms/${cfg.realm}/protocol/openid-connect`;
  return {
    authorization: `${base}/auth`,
    token: `${base}/token`,
    endSession: `${base}/logout`,
  };
}

/** URL d'autorisation (code flow + PKCE S256). */
export function buildAuthUrl(params: {
  authorization: string;
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
  scope: string;
  /** Action Keycloak initiée par l'app (AIA) : UPDATE_PASSWORD, CONFIGURE_TOTP… */
  kcAction?: string;
}): string {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    scope: params.scope,
    state: params.state,
    code_challenge: params.challenge,
    code_challenge_method: "S256",
  });
  // Application Initiated Action : Keycloak demande l'action (changement de mot
  // de passe, configuration TOTP…) puis renvoie sur redirect_uri avec un code.
  if (params.kcAction) query.set("kc_action", params.kcAction);
  return `${params.authorization}?${query.toString()}`;
}

/** Transforme la réponse du token endpoint en `TokenSet` daté. */
export function tokenSetFromResponse(resp: TokenResponse, now: number): TokenSet {
  const ttl = Math.max(0, (resp.expires_in ?? 60) - EXPIRY_MARGIN_S);
  return {
    accessToken: resp.access_token,
    refreshToken: resp.refresh_token,
    idToken: resp.id_token,
    expiresAt: now + ttl * 1000,
  };
}

/** Un `TokenSet` est utilisable s'il a un access token non expiré. */
export function isValid(tokens: TokenSet | null, now: number): boolean {
  return tokens !== null && Boolean(tokens.accessToken) && now < tokens.expiresAt;
}

/** Corps `x-www-form-urlencoded` d'un échange *authorization_code*. */
export function authorizationCodeBody(params: {
  code: string;
  redirectUri: string;
  clientId: string;
  codeVerifier: string;
}): string {
  return new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: params.codeVerifier,
  }).toString();
}

/** Corps `x-www-form-urlencoded` d'un *refresh_token*. */
export function refreshTokenBody(params: { refreshToken: string; clientId: string }): string {
  return new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: params.refreshToken,
    client_id: params.clientId,
  }).toString();
}

/** Décode (sans vérifier la signature) le payload d'un JWT. */
function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  try {
    const payload = jwt.split(".")[1];
    if (!payload) return null;
    return JSON.parse(
      decodeURIComponent(
        atob(payload.replace(/-/g, "+").replace(/_/g, "/"))
          .split("")
          .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
          .join(""),
      ),
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Décode (sans vérifier) les rôles realm d'un access token JWT. */
export function rolesFromAccessToken(accessToken: string): string[] {
  const json = decodeJwtPayload(accessToken) as { realm_access?: { roles?: string[] } } | null;
  return json?.realm_access?.roles ?? [];
}

export interface TokenClaims {
  username: string | null;
  name: string | null;
  email: string | null;
}

/** Décode (sans vérifier) l'identité portée par un access token JWT. */
export function claimsFromAccessToken(accessToken: string): TokenClaims {
  const json = decodeJwtPayload(accessToken) as {
    preferred_username?: string;
    name?: string;
    given_name?: string;
    family_name?: string;
    email?: string;
  } | null;
  const name =
    json?.name ??
    [json?.given_name, json?.family_name].filter(Boolean).join(" ").trim() ??
    null;
  return {
    username: json?.preferred_username ?? null,
    name: name || null,
    email: json?.email ?? null,
  };
}
