// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

// `AuthService` importe `electron` (shell) et `storage.ts` importe `app`/`safeStorage` :
// on fournit un stub minimal. La persistance réelle n'est pas exercée ici (store injecté).
vi.mock("electron", () => ({
  shell: { openExternal: vi.fn() },
  app: { getPath: () => "/tmp" },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString(),
  },
}));

import { AuthService } from "./index";
import type { TokenSet } from "./oidc";
import type { TokenStore } from "./storage";

const ENV = {
  ARCHITECTO_AUTH_ENABLED: "true",
  ARCHITECTO_KEYCLOAK_URL: "http://kc",
  ARCHITECTO_CORP_REALM: "corp",
  ARCHITECTO_DESKTOP_CLIENT_ID: "desktop",
};

class FakeStore implements TokenStore {
  data: TokenSet | null = null;
  load(): TokenSet | null {
    return this.data;
  }
  save(tokens: TokenSet): void {
    this.data = { ...tokens };
  }
  clear(): void {
    this.data = null;
  }
}

const future = (ms = 60_000): number => Date.now() + ms;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AuthService — persistance de session", () => {
  it("restaure une session dont l'access token est encore valide, sans réseau", async () => {
    const store = new FakeStore();
    store.data = { accessToken: "A", refreshToken: "R", expiresAt: future() };
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const svc = new AuthService(ENV, store);
    await svc.restore();

    expect(svc.status().authenticated).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await svc.getToken()).toBe("A");
  });

  it("rafraîchit au démarrage si l'access token est périmé et persiste les nouveaux jetons", async () => {
    const store = new FakeStore();
    store.data = { accessToken: "old", refreshToken: "R", expiresAt: Date.now() - 1 };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "newA", refresh_token: "newR", expires_in: 300 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const svc = new AuthService(ENV, store);
    await svc.restore();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(svc.status().authenticated).toBe(true);
    expect(await svc.getToken()).toBe("newA");
    expect(store.data?.refreshToken).toBe("newR"); // nouveau jeu persisté
  });

  it("efface la session persistée si le refresh échoue au démarrage", async () => {
    const store = new FakeStore();
    store.data = { accessToken: "old", refreshToken: "R", expiresAt: Date.now() - 1 };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 400 }));

    const svc = new AuthService(ENV, store);
    await svc.restore();

    expect(svc.status().authenticated).toBe(false);
    expect(store.data).toBeNull();
  });

  it("logout révoque la session Keycloak (back-channel) et purge le store", async () => {
    const store = new FakeStore();
    store.data = { accessToken: "A", refreshToken: "R", expiresAt: future() };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const svc = new AuthService(ENV, store);
    await svc.restore();
    const status = await svc.logout();

    expect(status.authenticated).toBe(false);
    expect(store.data).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toContain("/logout");
  });

  it("ne restaure rien quand l'auth est désactivée", async () => {
    const store = new FakeStore();
    store.data = { accessToken: "A", refreshToken: "R", expiresAt: future() };

    const svc = new AuthService({ ARCHITECTO_AUTH_ENABLED: "false" }, store);
    await svc.restore();

    expect(svc.status().authenticated).toBe(false);
  });
});
