import { describe, expect, it } from "vitest";

import { slugify } from "./slug";

describe("slugify", () => {
  it("minuscule + tirets", () => {
    expect(slugify("ACME Corp")).toBe("acme-corp");
  });

  it("retire les accents", () => {
    expect(slugify("Équipe Créa")).toBe("equipe-crea");
  });

  it("nettoie ponctuation et bords", () => {
    expect(slugify("  Hello, World!!  ")).toBe("hello-world");
  });

  it("chaîne vide si aucun caractère exploitable", () => {
    expect(slugify("—  —")).toBe("");
  });
});
