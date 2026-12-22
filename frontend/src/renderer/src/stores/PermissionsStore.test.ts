import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/api/client", () => ({ fetchMe: vi.fn() }));

import { fetchMe } from "@/api/client";
import { PermissionsStore } from "@/stores/PermissionsStore";

const mockFetchMe = vi.mocked(fetchMe);

beforeEach(() => {
  mockFetchMe.mockReset();
});

describe("PermissionsStore", () => {
  it("est permissif avant chargement (évite un clignotement)", () => {
    const store = new PermissionsStore();
    expect(store.ready).toBe(false);
    expect(store.can("chat:use")).toBe(true);
  });

  it("applique le jeu exact de permissions après chargement", async () => {
    mockFetchMe.mockResolvedValue({
      sub: "u1",
      realm: "corp",
      roles: ["custom-role"],
      permissions: ["app:use", "knowledge:read"],
    });
    const store = new PermissionsStore();
    await store.load();

    expect(store.ready).toBe(true);
    expect(store.can("knowledge:read")).toBe(true);
    expect(store.can("chat:use")).toBe(false);
    expect(store.roles).toEqual(["custom-role"]);
  });

  it("reste permissif si /me échoue", async () => {
    mockFetchMe.mockRejectedValue(new Error("boom"));
    const store = new PermissionsStore();
    await store.load();

    expect(store.permissions).toBe("all");
    expect(store.can("memory:read")).toBe(true);
  });

  it("reset repasse en état non chargé", async () => {
    mockFetchMe.mockResolvedValue({
      sub: "u1",
      realm: "corp",
      roles: [],
      permissions: ["app:use"],
    });
    const store = new PermissionsStore();
    await store.load();
    store.reset();

    expect(store.ready).toBe(false);
    expect(store.can("app:use")).toBe(true); // de nouveau permissif
  });
});
