// @vitest-environment node
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { challengeFor, createVerifier, randomState } from "./pkce";

describe("pkce", () => {
  it("génère un verifier base64url de 43 caractères", () => {
    const verifier = createVerifier();
    expect(verifier).toHaveLength(43);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/); // base64url, sans '=' ni '+/'
  });

  it("génère des verifiers distincts", () => {
    expect(createVerifier()).not.toBe(createVerifier());
  });

  it("challenge = base64url(sha256(verifier)) (S256)", () => {
    const verifier = "abc123";
    const expected = createHash("sha256").update(verifier).digest().toString("base64url");
    expect(challengeFor(verifier)).toBe(expected);
  });

  it("state est aléatoire et base64url", () => {
    expect(randomState()).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(randomState()).not.toBe(randomState());
  });
});
