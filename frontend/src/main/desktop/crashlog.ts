import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

// Journalisation locale des incidents du main process. Jamais d'envoi externe :
// les traces peuvent contenir des chemins, des URLs et des données utilisateur
// (vie privée). Un reporting externe (Sentry…) serait un choix explicite séparé.

export type CrashKind =
  | "uncaughtException"
  | "unhandledRejection"
  | "render-process-gone"
  | "child-process-gone";

/** Une ligne de journal horodatée, aplatie et bornée (évite les traces géantes). */
export function formatCrashLine(
  kind: CrashKind,
  detail: string,
  now: Date = new Date(),
): string {
  const clean = detail.replace(/\s+/g, " ").trim().slice(0, 2000);
  return `${now.toISOString()} [${kind}] ${clean}\n`;
}

/** Ajoute une ligne à `<logDir>/main.log` (best-effort, jamais bloquant). */
export async function appendCrashLog(logDir: string, line: string): Promise<void> {
  try {
    await mkdir(logDir, { recursive: true });
    await appendFile(join(logDir, "main.log"), line, "utf-8");
  } catch {
    /* journal best-effort : on n'aggrave pas un incident par une erreur d'E/S */
  }
}
