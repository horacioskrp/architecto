import { afterEach, describe, expect, it, vi } from "vitest";

import { ProjectsStore } from "@/stores/ProjectsStore";

const resp = (status: number, body: unknown): Response =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

const projectsPayload = {
  projects: [
    { slug: "togonou", name: "Togonou", decision_count: 3 },
    { slug: "isarwa", name: "Isarwa", decision_count: 1 },
  ],
};

afterEach(() => {
  (globalThis as { api?: unknown }).api = undefined;
  vi.restoreAllMocks();
});

describe("ProjectsStore", () => {
  it("load : renseigne la liste depuis /memory/projects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(200, projectsPayload)));
    const store = new ProjectsStore();
    await store.load();
    expect(store.loaded).toBe(true);
    expect(store.projects.map((p) => p.slug)).toEqual(["togonou", "isarwa"]);
  });

  it("load : erreur API -> liste vide, marquée chargée", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(500, {})));
    const store = new ProjectsStore();
    await store.load();
    expect(store.loaded).toBe(true);
    expect(store.projects).toEqual([]);
  });

  it("match : filtre sur slug/nom insensible à la casse ; vide -> tout", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(200, projectsPayload)));
    const store = new ProjectsStore();
    await store.load();
    expect(store.match("").length).toBe(2);
    expect(store.match("TOGO").map((p) => p.slug)).toEqual(["togonou"]);
    expect(store.match("zzz")).toEqual([]);
  });

  it("exists : vrai seulement pour un slug connu non vide", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(200, projectsPayload)));
    const store = new ProjectsStore();
    await store.load();
    expect(store.exists("isarwa")).toBe(true);
    expect(store.exists("nouveau")).toBe(false);
    expect(store.exists("")).toBe(false);
  });
});
