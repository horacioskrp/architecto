import { afterEach, describe, expect, it, vi } from "vitest";

import { authHeaders, fetchMe, setUnauthorizedHandler } from "@/api/client";

interface Bridge {
  getToken: () => Promise<string | null>;
}

function setBridge(bridge: Bridge | undefined): void {
  (globalThis as { api?: { auth?: Bridge } }).api = bridge ? { auth: bridge } : undefined;
}

afterEach(() => {
  setBridge(undefined);
  setUnauthorizedHandler(null);
  vi.restoreAllMocks();
});

describe("authHeaders", () => {
  it("sans pont (hors Electron) : aucun en-tête", async () => {
    setBridge(undefined);
    expect(await authHeaders()).toEqual({});
  });

  it("pont présent mais pas de token : aucun en-tête", async () => {
    setBridge({ getToken: () => Promise.resolve(null) });
    expect(await authHeaders()).toEqual({});
  });

  it("token disponible : en-tête Bearer", async () => {
    setBridge({ getToken: () => Promise.resolve("jwt-123") });
    expect(await authHeaders()).toEqual({ Authorization: "Bearer jwt-123" });
  });
});

describe("gestion du 401 (session expirée)", () => {
  const resp = (status: number, body: unknown = {}): Response =>
    ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

  it("401 : notifie le handler de session expirée", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(401)));
    await expect(fetchMe()).rejects.toThrow();
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("403 (sans permission) : ne déconnecte pas", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(403)));
    await expect(fetchMe()).rejects.toThrow();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("200 : n'appelle pas le handler", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(200, { roles: [], permissions: [] })));
    await fetchMe();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
