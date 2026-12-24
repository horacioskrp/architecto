import { describe, expect, it } from "vitest";

import {
  extensionForLang,
  filenameForCodeBlock,
  filenameForMessage,
  sanitizeFilename,
  slugify,
} from "@/lib/exportFile";

describe("extensionForLang", () => {
  it("mappe les langages connus (alias compris)", () => {
    expect(extensionForLang("sql")).toBe("sql");
    expect(extensionForLang("mermaid")).toBe("mmd");
    expect(extensionForLang("markdown")).toBe("md");
    expect(extensionForLang("typescript")).toBe("ts");
    expect(extensionForLang("python")).toBe("py");
    expect(extensionForLang("YAML")).toBe("yaml");
  });

  it("retombe sur txt pour un langage inconnu ou vide", () => {
    expect(extensionForLang("")).toBe("txt");
    expect(extensionForLang("brainfuck")).toBe("txt");
  });
});

describe("filenameForCodeBlock", () => {
  it("donne un nom parlant pour les langages courants", () => {
    expect(filenameForCodeBlock("sql")).toBe("schema.sql");
    expect(filenameForCodeBlock("mermaid")).toBe("diagram.mmd");
    expect(filenameForCodeBlock("md")).toBe("document.md");
    expect(filenameForCodeBlock("dockerfile")).toBe("Dockerfile");
  });

  it("construit code.<ext> sinon", () => {
    expect(filenameForCodeBlock("typescript")).toBe("code.ts");
    expect(filenameForCodeBlock("")).toBe("code.txt");
  });
});

describe("slugify", () => {
  it("translittère, met en minuscules et relie par des tirets", () => {
    expect(slugify("Décision d'Architecture")).toBe("decision-d-architecture");
  });

  it("élague les tirets de bord et borne la longueur", () => {
    expect(slugify("  !!! Hello ---")).toBe("hello");
    expect(slugify("a".repeat(80))).toHaveLength(48);
  });
});

describe("filenameForMessage", () => {
  it("dérive le nom du 1er titre markdown", () => {
    expect(filenameForMessage("# Choix de la base de données\n\ntexte")).toBe(
      "choix-de-la-base-de-donnees.md",
    );
    expect(filenameForMessage("## Sous-titre ##")).toBe("sous-titre.md");
  });

  it("retombe sur reponse.md sans titre exploitable", () => {
    expect(filenameForMessage("juste du texte sans titre")).toBe("reponse.md");
    expect(filenameForMessage("#\n")).toBe("reponse.md");
  });
});

describe("sanitizeFilename", () => {
  it("retire séparateurs de chemin et caractères interdits", () => {
    expect(sanitizeFilename("a/b\\c:d*e?.txt")).toBe("a-b-c-d-e-.txt");
    expect(sanitizeFilename("../../etc/passwd")).toBe("etc-passwd");
  });

  it("garantit un nom non vide", () => {
    expect(sanitizeFilename("")).toBe("export.txt");
    expect(sanitizeFilename("   ")).toBe("export.txt");
  });
});
