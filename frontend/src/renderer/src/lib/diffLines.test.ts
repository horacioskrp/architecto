import { describe, expect, it } from "vitest";

import { diffLines, diffStats } from "@/lib/diffLines";

describe("diffLines", () => {
  it("fichier nouveau : tout en ajout", () => {
    const d = diffLines("", "a\nb");
    expect(d).toEqual([
      { type: "add", text: "a" },
      { type: "add", text: "b" },
    ]);
  });

  it("identique : tout en contexte", () => {
    expect(diffLines("x\ny", "x\ny")).toEqual([
      { type: "ctx", text: "x" },
      { type: "ctx", text: "y" },
    ]);
  });

  it("remplacement d'une ligne au milieu", () => {
    const d = diffLines("a\nb\nc", "a\nB\nc");
    expect(d).toEqual([
      { type: "ctx", text: "a" },
      { type: "del", text: "b" },
      { type: "add", text: "B" },
      { type: "ctx", text: "c" },
    ]);
  });

  it("insertion conserve le contexte", () => {
    const d = diffLines("a\nc", "a\nb\nc");
    expect(d).toEqual([
      { type: "ctx", text: "a" },
      { type: "add", text: "b" },
      { type: "ctx", text: "c" },
    ]);
  });
});

describe("diffStats", () => {
  it("compte ajouts et suppressions", () => {
    const d = diffLines("a\nb\nc", "a\nB\nc\nd");
    expect(diffStats(d)).toEqual({ added: 2, removed: 1 });
  });
});
