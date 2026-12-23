import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthStore, type AuthStatus } from "@/stores/AuthStore";

interface Bridge {
  status: () => Promise<AuthStatus>;
  login: () => Promise<AuthStatus>;
  logout: () => Promise<AuthStatus>;
  getToken: () => Promise<string | null>;
  getProfile?: () => Promise<{ username: string | null; name: string | null; email: string | null } | null>;
  startAccountAction?: (action: string) => Promise<AuthStatus>;
}

function setBridge(bridge: Bridge | undefined): void {
  (globalThis as { api?: { auth?: Bridge } }).api = bridge ? { auth: bridge } : undefined;
}

afterEach(() => setBridge(undefined));

describe("AuthStore", () => {
  it("hors Electron (pas de pont) : auth désactivée, non bloquante", async () => {
    setBridge(undefined);
    const store = new AuthStore();
    await store.init();
    expect(store.ready).toBe(true);
    expect(store.enabled).toBe(false);
    expect(store.blocked).toBe(false);
  });

  it("auth active + non connecté : bloque l'UI", async () => {
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: false }),
      login: vi.fn(),
      logout: vi.fn(),
      getToken: vi.fn(),
    });
    const store = new AuthStore();
    await store.init();
    expect(store.blocked).toBe(true);
  });

  it("login réussi : débloque l'UI", async () => {
    const login = vi.fn(() => Promise.resolve({ enabled: true, authenticated: true }));
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: false }),
      login,
      logout: vi.fn(),
      getToken: vi.fn(),
    });
    const store = new AuthStore();
    await store.init();
    await store.login();
    expect(login).toHaveBeenCalledOnce();
    expect(store.authenticated).toBe(true);
    expect(store.blocked).toBe(false);
    expect(store.busy).toBe(false);
  });

  it("login en échec : message d'erreur, reste bloqué", async () => {
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: false }),
      login: () => Promise.reject(new Error("boom")),
      logout: vi.fn(),
      getToken: vi.fn(),
    });
    const store = new AuthStore();
    await store.init();
    await store.login();
    expect(store.error).not.toBeNull();
    expect(store.blocked).toBe(true);
    expect(store.busy).toBe(false);
  });

  it("logout : repasse non authentifié", async () => {
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: true }),
      login: vi.fn(),
      logout: () => Promise.resolve({ enabled: true, authenticated: false }),
      getToken: vi.fn(),
    });
    const store = new AuthStore();
    await store.init();
    expect(store.authenticated).toBe(true);
    await store.logout();
    expect(store.authenticated).toBe(false);
    expect(store.blocked).toBe(true);
  });

  it("markExpired (auth active) : repasse bloqué (retour login)", async () => {
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: true }),
      login: vi.fn(),
      logout: vi.fn(),
      getToken: vi.fn(),
    });
    const store = new AuthStore();
    await store.init();
    expect(store.blocked).toBe(false);
    store.markExpired();
    expect(store.authenticated).toBe(false);
    expect(store.blocked).toBe(true);
  });

  it("markExpired (auth désactivée) : sans effet, jamais bloqué", async () => {
    setBridge(undefined);
    const store = new AuthStore();
    await store.init(); // enabled=false
    store.markExpired();
    expect(store.blocked).toBe(false);
  });

  it("init authentifié : charge le profil", async () => {
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: true }),
      login: vi.fn(),
      logout: vi.fn(),
      getToken: vi.fn(),
      getProfile: () =>
        Promise.resolve({ username: "jdoe", name: "Jane Doe", email: "jane@x.io" }),
    });
    const store = new AuthStore();
    await store.init();
    await Promise.resolve(); // laisse loadProfile se résoudre
    expect(store.profile?.name).toBe("Jane Doe");
  });

  it("startAccountAction : relance le flux et met à jour le statut", async () => {
    const startAccountAction = vi.fn(() => Promise.resolve({ enabled: true, authenticated: true }));
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: true }),
      login: vi.fn(),
      logout: vi.fn(),
      getToken: vi.fn(),
      getProfile: () => Promise.resolve({ username: "jdoe", name: null, email: null }),
      startAccountAction,
    });
    const store = new AuthStore();
    await store.init();
    await store.startAccountAction("UPDATE_PASSWORD");
    expect(startAccountAction).toHaveBeenCalledWith("UPDATE_PASSWORD");
    expect(store.authenticated).toBe(true);
  });

  it("logout : efface le profil", async () => {
    setBridge({
      status: () => Promise.resolve({ enabled: true, authenticated: true }),
      login: vi.fn(),
      logout: () => Promise.resolve({ enabled: true, authenticated: false }),
      getToken: vi.fn(),
      getProfile: () => Promise.resolve({ username: "jdoe", name: "Jane Doe", email: null }),
    });
    const store = new AuthStore();
    await store.init();
    await Promise.resolve();
    await store.logout();
    expect(store.profile).toBeNull();
  });
});
