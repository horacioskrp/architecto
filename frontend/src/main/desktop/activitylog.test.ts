import { describe, expect, it } from "vitest";

import { formatActivityLine, parseActivityLines } from "./activitylog";

describe("formatActivityLine", () => {
  it("produit une ligne JSON horodatée et bornée", () => {
    const now = new Date("2026-01-02T03:04:05.000Z");
    const line = formatActivityLine("erp", "write", "src/index.ts", true, now);
    expect(line.endsWith("\n")).toBe(true);
    const o = JSON.parse(line.trim());
    expect(o).toEqual({
      at: "2026-01-02T03:04:05.000Z",
      slug: "erp",
      op: "write",
      path: "src/index.ts",
      ok: true,
    });
  });

  it("aplatit et borne les chemins géants", () => {
    const o = JSON.parse(formatActivityLine("p", "edit", `a${"x".repeat(5000)}\n b`, false).trim());
    expect(o.path.length).toBeLessThanOrEqual(1000);
    expect(o.path).not.toContain("\n");
    expect(o.ok).toBe(false);
  });
});

describe("parseActivityLines", () => {
  const log = [
    formatActivityLine("p", "write", "a.ts", true, new Date("2026-01-01T00:00:00Z")),
    "ligne corrompue {\n",
    formatActivityLine("p", "delete", "b.ts", false, new Date("2026-01-01T00:01:00Z")),
  ].join("");

  it("renvoie les entrées valides, la plus récente d'abord", () => {
    const out = parseActivityLines(log);
    expect(out).toHaveLength(2);
    expect(out[0].path).toBe("b.ts"); // plus récente d'abord
    expect(out[1].path).toBe("a.ts");
  });

  it("borne au nombre demandé", () => {
    expect(parseActivityLines(log, 1)).toHaveLength(1);
    expect(parseActivityLines(log, 1)[0].op).toBe("delete");
  });

  it("ignore les ops inconnues et le texte vide", () => {
    const bad = `${JSON.stringify({ at: "x", slug: "p", op: "read", path: "a", ok: true })}\n\n`;
    expect(parseActivityLines(bad)).toHaveLength(0);
  });
});
