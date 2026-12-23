import { describe, expect, it } from "vitest";

import {
  type Attachment,
  fenceLang,
  foldPayload,
  formatBytes,
  MAX_FILE_BYTES,
  readAttachments,
} from "@/lib/attachments";

const att = (name: string, content: string): Attachment => ({
  name,
  size: content.length,
  content,
});

describe("formatBytes", () => {
  it("formate en o/Ko/Mo (virgule décimale)", () => {
    expect(formatBytes(512)).toBe("512 o");
    expect(formatBytes(1536)).toBe("1,5 Ko");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2,0 Mo");
  });
});

describe("fenceLang", () => {
  it("déduit le langage de l'extension", () => {
    expect(fenceLang("schema.sql")).toBe("sql");
    expect(fenceLang("main.py")).toBe("python");
    expect(fenceLang("Dockerfile")).toBe("dockerfile");
    expect(fenceLang("notes.unknownext")).toBe("");
  });
});

describe("foldPayload", () => {
  it("texte seul : renvoie le texte nettoyé", () => {
    expect(foldPayload("  bonjour  ", [])).toBe("bonjour");
  });

  it("texte + pièces jointes : section repliée avec blocs de code", () => {
    const out = foldPayload("revois ceci", [att("a.sql", "SELECT 1;")]);
    expect(out).toContain("revois ceci");
    expect(out).toContain("===== Pièces jointes =====");
    expect(out).toContain("--- a.sql ---");
    expect(out).toContain("```sql\nSELECT 1;\n```");
  });

  it("pièces jointes sans texte : section seule, non vide", () => {
    const out = foldPayload("", [att("n.md", "# Titre")]);
    expect(out.startsWith("===== Pièces jointes =====")).toBe(true);
    expect(out.length).toBeGreaterThan(0);
  });

  it("barrière plus longue que tout ``` présent dans le contenu", () => {
    const out = foldPayload("", [att("x.md", "voir ``` ici")]);
    // fence doit être au moins ```` (4 backticks) pour englober le ``` interne
    expect(out).toContain("````markdown\nvoir ``` ici\n````");
  });
});

describe("readAttachments", () => {
  it("accepte un fichier texte et renseigne nom/taille/contenu", async () => {
    const f = new File(["hello world"], "greet.txt", { type: "text/plain" });
    const { accepted, rejected } = await readAttachments([f], []);
    expect(rejected).toEqual([]);
    expect(accepted).toHaveLength(1);
    expect(accepted[0].name).toBe("greet.txt");
    expect(accepted[0].content).toBe("hello world");
  });

  it("écarte les doublons de nom (déjà en attente)", async () => {
    const f = new File(["x"], "dup.txt");
    const { accepted, rejected } = await readAttachments([f], [att("dup.txt", "y")]);
    expect(accepted).toHaveLength(0);
    expect(rejected[0]).toEqual({ name: "dup.txt", reason: "déjà joint" });
  });

  it("écarte un fichier trop volumineux", async () => {
    const big = new File(["a".repeat(MAX_FILE_BYTES + 1)], "big.txt");
    const { accepted, rejected } = await readAttachments([big], []);
    expect(accepted).toHaveLength(0);
    expect(rejected[0].name).toBe("big.txt");
    expect(rejected[0].reason).toContain("volumineux");
  });

  it("écarte un contenu binaire (octet NUL)", async () => {
    const bin = new File(["ab\u0000cd"], "bin.dat");
    const { accepted, rejected } = await readAttachments([bin], []);
    expect(accepted).toHaveLength(0);
    expect(rejected[0]).toEqual({ name: "bin.dat", reason: "fichier non textuel" });
  });
});
