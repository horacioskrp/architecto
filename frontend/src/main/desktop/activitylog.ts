import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// Journal d'activité fichier de l'espace de travail : trace locale et horodatée
// des opérations *mutantes* (write/edit/delete) appliquées au dossier de l'agent.
// Jamais d'envoi externe (vie privée : les chemins révèlent la structure d'un
// projet). Sert d'audit consultable et de garde-fou « qu'a fait l'agent ? ».
// Les lectures/listages ne sont pas journalisés (volume, aucun effet de bord).

/** Opérations tracées (mutantes uniquement). */
export type ActivityOp = "write" | "edit" | "delete";

/** Une entrée du journal, telle que relue par l'UI. */
export interface ActivityEntry {
  at: string; // ISO 8601
  slug: string; // projet
  op: ActivityOp;
  path: string; // chemin relatif à la racine
  ok: boolean; // l'opération a-t-elle réussi ?
}

const LOG_FILE = "workspace-activity.log";

/**
 * Formate une entrée en une ligne JSON autonome (un objet par ligne). Le chemin
 * est borné pour éviter des lignes géantes ; le JSON garantit une relecture sûre.
 */
export function formatActivityLine(
  slug: string,
  op: ActivityOp,
  path: string,
  ok: boolean,
  now: Date = new Date(),
): string {
  const entry: ActivityEntry = {
    at: now.toISOString(),
    slug: String(slug).slice(0, 200),
    op,
    path: String(path).replace(/\s+/g, " ").trim().slice(0, 1000),
    ok,
  };
  return `${JSON.stringify(entry)}\n`;
}

/**
 * Relit le texte d'un journal et renvoie les `max` dernières entrées valides, la
 * plus récente d'abord. Les lignes illisibles (corrompues, format ancien) sont
 * ignorées sans erreur.
 */
export function parseActivityLines(text: string, max = 50): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0 && out.length < max; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const o = JSON.parse(line) as Partial<ActivityEntry>;
      if (
        typeof o.at === "string" &&
        typeof o.slug === "string" &&
        (o.op === "write" || o.op === "edit" || o.op === "delete") &&
        typeof o.path === "string" &&
        typeof o.ok === "boolean"
      ) {
        out.push(o as ActivityEntry);
      }
    } catch {
      /* ligne illisible : ignorée */
    }
  }
  return out;
}

/** Ajoute une ligne au journal (best-effort, jamais bloquant ni fatal). */
export async function appendActivityLog(logDir: string, line: string): Promise<void> {
  try {
    await mkdir(logDir, { recursive: true });
    await appendFile(join(logDir, LOG_FILE), line, "utf-8");
  } catch {
    /* journal best-effort : une E/S ratée n'interrompt pas l'opération fichier */
  }
}

/** Lit les `max` dernières entrées du journal (vide si absent/illisible). */
export async function readActivityLog(logDir: string, max = 50): Promise<ActivityEntry[]> {
  try {
    const text = await readFile(join(logDir, LOG_FILE), "utf-8");
    return parseActivityLines(text, max);
  } catch {
    return [];
  }
}
