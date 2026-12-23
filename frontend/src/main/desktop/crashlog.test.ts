// @vitest-environment node
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { appendCrashLog, formatCrashLine } from "./crashlog";

describe("formatCrashLine", () => {
  it("horodate, étiquette et aplatit le détail", () => {
    const line = formatCrashLine(
      "uncaughtException",
      "Error: boom\n  at x",
      new Date("2026-01-01T00:00:00.000Z"),
    );
    expect(line).toBe("2026-01-01T00:00:00.000Z [uncaughtException] Error: boom at x\n");
  });

  it("borne les traces très longues", () => {
    const line = formatCrashLine("unhandledRejection", "x".repeat(5000));
    expect(line.length).toBeLessThan(2100);
  });
});

describe("appendCrashLog", () => {
  const dir = join(tmpdir(), `architecto-crashlog-${Date.now()}`);

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("crée le dossier et ajoute les lignes à main.log", async () => {
    await appendCrashLog(dir, "ligne 1\n");
    await appendCrashLog(dir, "ligne 2\n");
    const content = await readFile(join(dir, "main.log"), "utf-8");
    expect(content).toBe("ligne 1\nligne 2\n");
  });
});
