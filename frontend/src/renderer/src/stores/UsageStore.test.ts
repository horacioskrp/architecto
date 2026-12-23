import { afterEach, describe, expect, it, vi } from "vitest";

import { UsageStore } from "@/stores/UsageStore";

const resp = (status: number, body: unknown = {}): Response =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

afterEach(() => {
  (globalThis as { api?: unknown }).api = undefined;
  vi.restoreAllMocks();
});

describe("UsageStore", () => {
  it("load : renseigne la synthèse depuis /me/usage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        resp(200, { user_id: "me", total_tokens: 42, calls: 3, by_day: [], by_model: [] }),
      ),
    );
    const store = new UsageStore();
    await store.load();
    expect(store.summary?.total_tokens).toBe(42);
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
  });

  it("load : erreur API -> message, pas de synthèse", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(500)));
    const store = new UsageStore();
    await store.load();
    expect(store.summary).toBeNull();
    expect(store.error).not.toBeNull();
  });
});
