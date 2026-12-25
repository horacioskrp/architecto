import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type ActivityEntry, WorkspaceStore, type WorkspaceRec } from "@/stores/WorkspaceStore";

// Faux pont preload : enregistre les appels et sert des valeurs contrôlées.
function fakeBridge(rec: WorkspaceRec | null, activity: ActivityEntry[] = []) {
  return {
    choose: vi.fn(async () => rec),
    get: vi.fn(async () => rec),
    clear: vi.fn(async () => undefined),
    list: vi.fn(),
    read: vi.fn(),
    write: vi.fn(),
    edit: vi.fn(),
    delete: vi.fn(),
    trust: vi.fn(async () => undefined),
    setDeny: vi.fn(async () => undefined),
    activity: vi.fn(async () => activity),
  };
}

function install(bridge: ReturnType<typeof fakeBridge>): void {
  (globalThis as { api?: unknown }).api = { workspace: bridge };
}

afterEach(() => {
  delete (globalThis as { api?: unknown }).api;
});

describe("WorkspaceStore", () => {
  it("expose l'indisponibilité hors Electron", () => {
    const s = new WorkspaceStore();
    expect(s.available).toBe(false);
  });

  describe("avec pont", () => {
    let bridge: ReturnType<typeof fakeBridge>;
    let store: WorkspaceStore;

    beforeEach(() => {
      bridge = fakeBridge({ root: "/projets/app", trusted: true, deny: ["secrets"] });
      install(bridge);
      store = new WorkspaceStore();
    });

    it("refresh ingère racine, confiance et denylist", async () => {
      await store.refresh("erp");
      expect(store.rootFor("erp")).toBe("/projets/app");
      expect(store.isTrusted("erp")).toBe(true);
      expect(store.denyFor("erp")).toEqual(["secrets"]);
    });

    it("setTrusted persiste et met à jour l'état", async () => {
      await store.setTrusted("erp", false);
      expect(bridge.trust).toHaveBeenCalledWith("erp", false);
      expect(store.isTrusted("erp")).toBe(false);
    });

    it("trust (always) persiste la confiance", () => {
      store.trust("erp");
      expect(store.isTrusted("erp")).toBe(true);
      expect(bridge.trust).toHaveBeenCalledWith("erp", true);
    });

    it("setDeny nettoie, dédoublonne et persiste", async () => {
      await store.setDeny("erp", [" tmp ", "tmp", "", "*.pdf"]);
      expect(bridge.setDeny).toHaveBeenCalledWith("erp", ["tmp", "*.pdf"]);
      expect(store.denyFor("erp")).toEqual(["tmp", "*.pdf"]);
    });

    it("clear oublie racine et réglages", async () => {
      await store.refresh("erp");
      await store.clear("erp");
      expect(bridge.clear).toHaveBeenCalledWith("erp");
      expect(store.rootFor("erp")).toBeUndefined();
      expect(store.isTrusted("erp")).toBe(false);
    });

    it("loadActivity charge le journal", async () => {
      bridge = fakeBridge(null, [
        { at: "2026-01-01T00:00:00Z", slug: "erp", op: "write", path: "a.ts", ok: true },
      ]);
      install(bridge);
      store = new WorkspaceStore();
      await store.loadActivity(10);
      expect(bridge.activity).toHaveBeenCalledWith(10);
      expect(store.activity).toHaveLength(1);
      expect(store.activity[0].path).toBe("a.ts");
    });
  });
});
