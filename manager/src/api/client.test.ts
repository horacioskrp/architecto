import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, createOrg, listOrgs, setUserEnabled } from "./client";

function mockFetch(status: number, body: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(body),
      } as Response),
    ),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("listOrgs déballe le tableau", async () => {
    mockFetch(200, { organizations: [{ id: "1", slug: "acme", name: "ACME" }] });
    const orgs = await listOrgs();
    expect(orgs).toHaveLength(1);
    expect(orgs[0].slug).toBe("acme");
  });

  it("createOrg POST en JSON et renvoie l'org", async () => {
    mockFetch(201, { id: "2", slug: "beta", name: "Beta" });
    const org = await createOrg("beta", "Beta");
    expect(org.id).toBe("2");
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call[0]).toContain("/management/orgs");
    expect((call[1] as RequestInit).method).toBe("POST");
  });

  it("sans auth (dev) : aucune en-tête Authorization", async () => {
    mockFetch(200, { organizations: [] });
    await listOrgs();
    const headers = (vi.mocked(fetch).mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it("204 : résout sans corps", async () => {
    mockFetch(204, null);
    await expect(setUserEnabled("u1", false)).resolves.toBeUndefined();
  });

  it("erreur HTTP -> ApiError avec statut", async () => {
    mockFetch(409, {});
    await expect(createOrg("dup", "Dup")).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
    });
    await expect(createOrg("dup", "Dup")).rejects.toBeInstanceOf(ApiError);
  });
});
