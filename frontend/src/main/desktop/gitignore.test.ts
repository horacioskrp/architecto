import { describe, expect, it } from "vitest";

import { isIgnored, parseGitignore } from "./gitignore";

const rules = parseGitignore(
  [
    "# commentaire",
    "",
    "node_modules",
    "*.log",
    "dist/",
    "/build",
    "coverage/**",
    "!keep.log", // négation non prise en charge → ignorée
  ].join("\n"),
);

describe("parseGitignore", () => {
  it("ignore commentaires, lignes vides et négations", () => {
    // 5 motifs retenus : node_modules, *.log, dist/, /build, coverage/** (!keep.log écarté).
    expect(rules).toHaveLength(5);
  });
});

describe("isIgnored", () => {
  it("correspond par nom de base à n'importe quelle profondeur", () => {
    expect(isIgnored("node_modules", true, rules)).toBe(true);
    expect(isIgnored("src/node_modules", true, rules)).toBe(true);
    expect(isIgnored("app.log", false, rules)).toBe(true);
    expect(isIgnored("logs/app.log", false, rules)).toBe(true);
  });

  it("respecte les motifs dossier (foo/)", () => {
    expect(isIgnored("dist", true, rules)).toBe(true);
    expect(isIgnored("dist", false, rules)).toBe(false); // fichier nommé dist : non ignoré
  });

  it("respecte l'ancrage racine (/build)", () => {
    expect(isIgnored("build", true, rules)).toBe(true);
    expect(isIgnored("src/build", true, rules)).toBe(false); // non ancré à la racine
  });

  it("gère le joker ** traversant", () => {
    expect(isIgnored("coverage/unit/x.html", false, rules)).toBe(true);
  });

  it("laisse passer les fichiers ordinaires", () => {
    expect(isIgnored("src/index.ts", false, rules)).toBe(false);
    expect(isIgnored("README.md", false, rules)).toBe(false);
    expect(isIgnored("keep.log", false, rules)).toBe(true); // négation non gérée → reste ignoré
  });
});
