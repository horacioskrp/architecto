import { afterEach, describe, expect, it } from "vitest";

import { authHeaders } from "@/api/client";

interface Bridge {
  getToken: () => Promise<string | null>;
}

function setBridge(bridge: Bridge | undefined): void {
  (globalThis as { api?: { auth?: Bridge } }).api = bridge ? { auth: bridge } : undefined;
}

afterEach(() => setBridge(undefined));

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
