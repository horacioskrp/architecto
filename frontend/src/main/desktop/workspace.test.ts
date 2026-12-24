import { resolve, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { isDeniedPath, isDeniedSegment, looksBinary, resolveWithinRoot } from "./workspace";

const ROOT = resolve("/projects/app");

describe("resolveWithinRoot", () => {
  it("accepte un chemin relatif à l'intérieur", () => {
    expect(resolveWithinRoot(ROOT, "src/index.ts")).toBe(resolve(ROOT, "src/index.ts"));
    expect(resolveWithinRoot(ROOT, "a/b/c.txt")).toBe(resolve(ROOT, "a/b/c.txt"));
  });

  it("mappe la racine pour listage", () => {
    expect(resolveWithinRoot(ROOT, "")).toBe(ROOT);
    expect(resolveWithinRoot(ROOT, ".")).toBe(ROOT);
  });

  it("refuse la traversée hors racine", () => {
    expect(resolveWithinRoot(ROOT, "../secrets.txt")).toBeNull();
    expect(resolveWithinRoot(ROOT, "src/../../etc/passwd")).toBeNull();
    expect(resolveWithinRoot(ROOT, "..")).toBeNull();
  });

  it("refuse un chemin absolu", () => {
    expect(resolveWithinRoot(ROOT, `${sep}etc${sep}passwd`)).toBeNull();
    expect(resolveWithinRoot(ROOT, resolve("/elsewhere/x"))).toBeNull();
  });

  it("refuse les octets nuls et les segments interdits", () => {
    expect(resolveWithinRoot(ROOT, "a\u0000b")).toBeNull();
    expect(resolveWithinRoot(ROOT, ".git/config")).toBeNull();
    expect(resolveWithinRoot(ROOT, "node_modules/x/index.js")).toBeNull();
    expect(resolveWithinRoot(ROOT, ".env")).toBeNull();
  });
});

describe("isDeniedSegment / isDeniedPath", () => {
  it("bloque dossiers sensibles et secrets", () => {
    expect(isDeniedSegment(".git")).toBe(true);
    expect(isDeniedSegment("node_modules")).toBe(true);
    expect(isDeniedSegment(".env")).toBe(true);
    expect(isDeniedSegment(".env.local")).toBe(true);
    expect(isDeniedSegment("server.pem")).toBe(true);
    expect(isDeniedSegment("private.key")).toBe(true);
  });

  it("laisse passer les fichiers ordinaires", () => {
    expect(isDeniedSegment("index.ts")).toBe(false);
    expect(isDeniedSegment("README.md")).toBe(false);
    expect(isDeniedPath("src/features/auth.ts")).toBe(false);
    expect(isDeniedPath("src/.env.example")).toBe(true); // .env.* interdit même imbriqué
  });
});

describe("looksBinary", () => {
  it("détecte le binaire, accepte le texte", () => {
    expect(looksBinary("const x = 1;")).toBe(false);
    expect(looksBinary("a\u0000b")).toBe(true);
    expect(looksBinary("\uFFFD".repeat(20))).toBe(true);
  });
});
