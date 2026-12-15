import { describe, expect, it } from "vitest";

import { challengeFor, createVerifier, randomState } from "./pkce";

describe("pkce", () => {
  it("verifier : 43 caractères base64url, aléatoire", () => {
    const v = createVerifier();
    expect(v).toHaveLength(43);
    expect(v).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(createVerifier()).not.toBe(createVerifier());
  });

  it("challenge S256 : déterministe et base64url", async () => {
    const a = await challengeFor("abc123");
    const b = await challengeFor("abc123");
    expect(a).toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(a).not.toContain("=");
  });

  it("state : base64url, aléatoire", () => {
    expect(randomState()).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(randomState()).not.toBe(randomState());
  });
});
