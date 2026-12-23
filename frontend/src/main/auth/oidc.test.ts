// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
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

/** Fabrique un JWT factice (payload base64url), signature ignorée. */
function fakeJwt(claims: Record<string, unknown>): string {
  return `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
}

describe("authConfigFromEnv", () => {
  it("auth désactivée par défaut, valeurs par défaut sensées", () => {
    const cfg = authConfigFromEnv({});
    expect(cfg.enabled).toBe(false);
    expect(cfg.realm).toBe("architecto-corp");
    expect(cfg.clientId).toBe("architecto-desktop");
    expect(cfg.scope).toContain("openid");
  });

  it("lit l'environnement (enabled insensible à la casse)", () => {
    const cfg = authConfigFromEnv({
      ARCHITECTO_AUTH_ENABLED: "TRUE",
      ARCHITECTO_KEYCLOAK_URL: "https://id.example.com/",
      ARCHITECTO_CORP_REALM: "acme",
    });
    expect(cfg.enabled).toBe(true);
    expect(cfg.realm).toBe("acme");
    expect(cfg.baseUrl).toBe("https://id.example.com/");
  });
});

describe("endpoints", () => {
  it("dérive les endpoints du realm et normalise le slash final", () => {
    const eps = endpoints({
      enabled: true,
      baseUrl: "http://localhost:8080/",
      realm: "architecto-corp",
      clientId: "x",
      scope: "openid",
    });
    const base = "http://localhost:8080/realms/architecto-corp/protocol/openid-connect";
    expect(eps.authorization).toBe(`${base}/auth`);
    expect(eps.token).toBe(`${base}/token`);
    expect(eps.endSession).toBe(`${base}/logout`);
  });
});

describe("buildAuthUrl", () => {
  it("assemble les paramètres du code flow + PKCE S256", () => {
    const url = new URL(
      buildAuthUrl({
        authorization: "http://kc/auth",
        clientId: "desktop",
        redirectUri: "http://127.0.0.1:5000/callback",
        challenge: "CHAL",
        state: "ST",
        scope: "openid profile",
      }),
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("desktop");
    expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:5000/callback");
    expect(url.searchParams.get("code_challenge")).toBe("CHAL");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe("ST");
  });
});

describe("parseCallback", () => {
  it("extrait code et state", () => {
    expect(parseCallback("/callback?code=abc&state=xyz")).toEqual({
      code: "abc",
      state: "xyz",
      error: undefined,
    });
  });

  it("remonte une erreur OAuth", () => {
    expect(parseCallback("/callback?error=access_denied").error).toBe("access_denied");
  });
});

describe("tokenSet / isValid", () => {
  it("calcule l'expiration avec une marge de 30 s", () => {
    const now = 1_000_000;
    const ts = tokenSetFromResponse(
      { access_token: "at", refresh_token: "rt", expires_in: 300 },
      now,
    );
    expect(ts.accessToken).toBe("at");
    expect(ts.refreshToken).toBe("rt");
    expect(ts.expiresAt).toBe(now + (300 - 30) * 1000);
  });

  it("isValid: vrai avant l'échéance, faux après ou si null", () => {
    const now = 1_000_000;
    const ts = tokenSetFromResponse({ access_token: "at", expires_in: 300 }, now);
    expect(isValid(ts, now)).toBe(true);
    expect(isValid(ts, ts.expiresAt + 1)).toBe(false);
    expect(isValid(null, now)).toBe(false);
  });
});

describe("corps de requête", () => {
  it("authorization_code", () => {
    const body = new URLSearchParams(
      authorizationCodeBody({
        code: "c",
        redirectUri: "http://127.0.0.1:1/callback",
        clientId: "desktop",
        codeVerifier: "v",
      }),
    );
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("c");
    expect(body.get("code_verifier")).toBe("v");
  });

  it("refresh_token", () => {
    const body = new URLSearchParams(refreshTokenBody({ refreshToken: "r", clientId: "desktop" }));
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("r");
  });

  it("logout (back-channel)", () => {
    const body = new URLSearchParams(logoutBody({ refreshToken: "r", clientId: "desktop" }));
    expect(body.get("client_id")).toBe("desktop");
    expect(body.get("refresh_token")).toBe("r");
  });
});

describe("buildAuthUrl — kc_action (AIA)", () => {
  const base = {
    authorization: "https://kc/auth",
    clientId: "desktop",
    redirectUri: "http://127.0.0.1:1/callback",
    challenge: "c",
    state: "s",
    scope: "openid",
  };

  it("sans kcAction : pas de paramètre kc_action", () => {
    const url = new URL(buildAuthUrl(base));
    expect(url.searchParams.has("kc_action")).toBe(false);
  });

  it("avec kcAction : ajoute kc_action", () => {
    const url = new URL(buildAuthUrl({ ...base, kcAction: "UPDATE_PASSWORD" }));
    expect(url.searchParams.get("kc_action")).toBe("UPDATE_PASSWORD");
  });
});

describe("claimsFromToken", () => {
  it("extrait identifiant, nom et email", () => {
    const token = fakeJwt({ preferred_username: "jdoe", name: "Jane Doe", email: "jane@x.io" });
    expect(claimsFromToken(token)).toEqual({
      username: "jdoe",
      name: "Jane Doe",
      email: "jane@x.io",
    });
  });

  it("reconstruit le nom depuis given/family si `name` absent", () => {
    const token = fakeJwt({ given_name: "Jane", family_name: "Doe" });
    expect(claimsFromToken(token).name).toBe("Jane Doe");
  });

  it("token illisible : champs à null", () => {
    expect(claimsFromToken("pas-un-jwt")).toEqual({
      username: null,
      name: null,
      email: null,
    });
  });
});
