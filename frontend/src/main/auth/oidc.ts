// Logique OIDC pure (dérivation d'endpoints, URL d'autorisation, jetons) —
// sans dépendance Electron ni réseau, pour être testable unitairement.

export interface AuthConfig {
  /** Auth activée côté client (sinon aucune porte de login, aucun Bearer). */
  enabled: boolean;
  /** Base Keycloak, ex. `http://localhost:8080`. */
  baseUrl: string;
  /** Realm des utilisateurs entreprise. */
  realm: string;
  /** Client public PKCE (desktop). */
  clientId: string;
  /** Scopes demandés. */
  scope: string;
}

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

/** Réponse brute du *token endpoint* OIDC (champs utiles). */
export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
}

const DEFAULTS = {
  realm: "architecto-corp",
  clientId: "architecto-desktop",
  scope: "openid profile email",
};

// Marge retranchée à `expires_in` : on considère un jeton expiré 30 s avant
// l'échéance réelle, pour ne jamais partir en requête avec un jeton au bord.
const EXPIRY_MARGIN_S = 30;

/** Construit la config auth depuis l'environnement (auth désactivée par défaut). */
export function authConfigFromEnv(env: Record<string, string | undefined>): AuthConfig {
  return {
    enabled: (env["ARCHITECTO_AUTH_ENABLED"] ?? "false").toLowerCase() === "true",
    baseUrl: env["ARCHITECTO_KEYCLOAK_URL"] ?? "http://localhost:8080",
    realm: env["ARCHITECTO_CORP_REALM"] ?? DEFAULTS.realm,
    clientId: env["ARCHITECTO_DESKTOP_CLIENT_ID"] ?? DEFAULTS.clientId,
    scope: env["ARCHITECTO_AUTH_SCOPE"] ?? DEFAULTS.scope,
  };
}

/** Endpoints OIDC du realm, dérivés de la base (jamais codés en dur). */
export function endpoints(config: AuthConfig): Endpoints {
  const base = `${config.baseUrl.replace(/\/+$/, "")}/realms/${config.realm}/protocol/openid-connect`;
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

/** Informations de profil extraites du token (affichage uniquement). */
export interface ProfileClaims {
  username: string | null;
  name: string | null;
  email: string | null;
}

/** Décode (sans vérifier la signature) le payload d'un JWT. */
function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  try {
    const payload = jwt.split(".")[1];
    if (!payload) return null;
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Claims de profil (nom, email, identifiant) portés par l'access token. */
export function claimsFromToken(accessToken: string): ProfileClaims {
  const json = decodeJwtPayload(accessToken) as {
    preferred_username?: string;
    name?: string;
    given_name?: string;
    family_name?: string;
    email?: string;
  } | null;
  const fullName =
    json?.name ?? [json?.given_name, json?.family_name].filter(Boolean).join(" ").trim();
  return {
    username: json?.preferred_username ?? null,
    name: fullName || null,
    email: json?.email ?? null,
  };
}

/** Extrait `code`/`state`/`error` d'une URL de callback loopback. */
export function parseCallback(rawUrl: string): { code?: string; state?: string; error?: string } {
  const url = new URL(rawUrl, "http://127.0.0.1");
  const get = (k: string): string | undefined => url.searchParams.get(k) ?? undefined;
  return { code: get("code"), state: get("state"), error: get("error") };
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

/**
 * Corps `x-www-form-urlencoded` d'une déconnexion Keycloak (back-channel).
 * Révoque la session côté serveur à partir du refresh token, sans navigateur.
 */
export function logoutBody(params: { refreshToken: string; clientId: string }): string {
  return new URLSearchParams({
    client_id: params.clientId,
    refresh_token: params.refreshToken,
  }).toString();
}
