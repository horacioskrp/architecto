import { describe, expect, it } from "vitest";

import {
  authorizationCodeBody,
  buildAuthUrl,
  claimsFromAccessToken,
  endpoints,
  isValid,
  refreshTokenBody,
  rolesFromAccessToken,
  tokenSetFromResponse,
} from "./oidc";

/** Fabrique un JWT (payload seul, non signé) pour les tests. */
function jwtOf(payload: Record<string, unknown>): string {
  const b64 = btoa(JSON.stringify(payload))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `header.${b64}.sig`;
}

describe("endpoints", () => {
  it("dérive du realm et normalise le slash final", () => {
    const eps = endpoints({ keycloakUrl: "http://localhost:8080/", realm: "architecto-manager" });
    const base = "http://localhost:8080/realms/architecto-manager/protocol/openid-connect";
    expect(eps.authorization).toBe(`${base}/auth`);
    expect(eps.token).toBe(`${base}/token`);
    expect(eps.endSession).toBe(`${base}/logout`);
  });
});

describe("buildAuthUrl", () => {
  it("assemble code flow + PKCE S256", () => {
    const url = new URL(
      buildAuthUrl({
        authorization: "http://kc/auth",
        clientId: "manager-web",
        redirectUri: "http://localhost:5174/",
        challenge: "CHAL",
        state: "ST",
        scope: "openid",
      }),
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("manager-web");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:5174/");
    expect(url.searchParams.has("kc_action")).toBe(false);
  });

  it("ajoute kc_action pour une Application Initiated Action", () => {
    const url = new URL(
      buildAuthUrl({
        authorization: "http://kc/auth",
        clientId: "manager-web",
        redirectUri: "http://localhost:5174/",
        challenge: "CHAL",
        state: "ST",
        scope: "openid",
        kcAction: "UPDATE_PASSWORD",
      }),
    );
    expect(url.searchParams.get("kc_action")).toBe("UPDATE_PASSWORD");
  });
});

describe("tokenSet / isValid", () => {
  it("expiration avec marge de 30 s", () => {
    const now = 1_000_000;
    const ts = tokenSetFromResponse({ access_token: "at", expires_in: 300 }, now);
    expect(ts.expiresAt).toBe(now + (300 - 30) * 1000);
    expect(isValid(ts, now)).toBe(true);
    expect(isValid(ts, ts.expiresAt + 1)).toBe(false);
    expect(isValid(null, now)).toBe(false);
  });
});

describe("corps de requête", () => {
  it("authorization_code", () => {
    const body = new URLSearchParams(
      authorizationCodeBody({ code: "c", redirectUri: "r", clientId: "m", codeVerifier: "v" }),
    );
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code_verifier")).toBe("v");
  });

  it("refresh_token", () => {
    const body = new URLSearchParams(refreshTokenBody({ refreshToken: "r", clientId: "m" }));
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("r");
  });
});

describe("rolesFromAccessToken", () => {
  it("extrait realm_access.roles d'un JWT", () => {
    const jwt = jwtOf({ realm_access: { roles: ["platform-admin", "auditor"] } });
    expect(rolesFromAccessToken(jwt)).toEqual(["platform-admin", "auditor"]);
  });

  it("renvoie [] sur token illisible", () => {
    expect(rolesFromAccessToken("pas-un-jwt")).toEqual([]);
  });
});

describe("claimsFromAccessToken", () => {
  it("extrait identifiant, nom et email", () => {
    const jwt = jwtOf({ preferred_username: "admin", name: "Alice Admin", email: "a@x.test" });
    expect(claimsFromAccessToken(jwt)).toEqual({
      username: "admin",
      name: "Alice Admin",
      email: "a@x.test",
    });
  });

  it("reconstruit le nom depuis given_name/family_name", () => {
    const jwt = jwtOf({ preferred_username: "bob", given_name: "Bob", family_name: "Martin" });
    expect(claimsFromAccessToken(jwt).name).toBe("Bob Martin");
  });

  it("renvoie des null sur token illisible", () => {
    expect(claimsFromAccessToken("pas-un-jwt")).toEqual({
      username: null,
      name: null,
      email: null,
    });
  });
});
