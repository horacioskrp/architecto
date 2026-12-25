// Espace de travail projet : le client Electron est le SEUL à toucher le disque de
// l'utilisateur, confiné à une racine que l'utilisateur a explicitement autorisée.
// L'agent (backend, Docker) ne fait que *demander* des opérations ; rien ici ne fait
// confiance à un chemin venant du backend — tout est résolu puis vérifié contre la
// racine (garde traversée + lien symbolique).

import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { app, type BrowserWindow, dialog, ipcMain } from "electron";

import {
  type ActivityOp,
  appendActivityLog,
  formatActivityLine,
  readActivityLog,
} from "./activitylog";
import { type GitignoreRule, isIgnored, parseGitignore } from "./gitignore";

// ---------------------------------------------------------------------------
// Garde-fous purs (exportés pour les tests) — logique lexicale, sans I/O.
// ---------------------------------------------------------------------------

/** Plafond de lecture d'un fichier (512 Ko) — garde le contexte raisonnable. */
export const MAX_READ_BYTES = 512 * 1024;
/** Plafond d'écriture d'un fichier (2 Mo). */
export const MAX_WRITE_BYTES = 2 * 1024 * 1024;
/** Nombre maximum d'entrées renvoyées par un listage. */
export const MAX_LIST_ENTRIES = 1000;

/**
 * Un segment de chemin est-il interdit par défaut ? Bloque les dossiers sensibles
 * (`.git`, `node_modules`, VCS) et les secrets (`.env*`, clés). Appliqué à chaque
 * segment du chemin relatif.
 */
export function isDeniedSegment(segment: string, extra: readonly string[] = []): boolean {
  const s = segment.toLowerCase();
  if ([".git", "node_modules", ".svn", ".hg", ".ssh", ".aws", ".gnupg"].includes(s)) {
    return true;
  }
  if (s === ".env" || s.startsWith(".env.")) return true;
  if (s.endsWith(".pem") || s.endsWith(".key") || s === "id_rsa" || s === ".npmrc") return true;
  // Denylist additionnelle configurée par projet (segments exacts, insensible à la casse).
  if (extra.some((p) => p && s === p.toLowerCase())) return true;
  return false;
}

/** Le chemin relatif traverse-t-il un segment interdit ? */
export function isDeniedPath(relPath: string, extra: readonly string[] = []): boolean {
  return relPath
    .split(/[\\/]+/)
    .filter(Boolean)
    .some((seg) => isDeniedSegment(seg, extra));
}

/**
 * Résout `relPath` contre `root` et garantit lexicalement qu'il reste à l'intérieur.
 * Renvoie le chemin absolu, ou `null` si : chemin absolu fourni, octet nul,
 * traversée `..` hors racine, ou segment interdit. `""`/`"."` → la racine (listage).
 */
export function resolveWithinRoot(
  root: string,
  relPath: string,
  extraDeny: readonly string[] = [],
): string | null {
  if (typeof relPath !== "string" || relPath.includes("\u0000")) return null;
  if (isAbsolute(relPath)) return null;
  if (isDeniedPath(relPath, extraDeny)) return null;

  const abs = resolve(root, relPath);
  const rel = relative(root, abs);
  if (rel === "") return abs; // la racine elle-même
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return abs;
}

/** Un contenu décodé ressemble-t-il à du binaire (octet nul / trop de �) ? */
export function looksBinary(content: string): boolean {
  if (content.includes("\u0000")) return true;
  const replacements = (content.match(/\uFFFD/g) ?? []).length;
  return content.length > 0 && replacements / content.length > 0.1;
}

// ---------------------------------------------------------------------------
// Résultats d'opérations : structurés (jamais une exception IPC brute), car ils
// deviennent le contenu des ToolMessage renvoyés à l'agent (phase 3).
// ---------------------------------------------------------------------------

export type OpResult =
  | { ok: true; [k: string]: unknown }
  | { ok: false; error: string };

function fail(error: string): OpResult {
  return { ok: false, error };
}

// ---------------------------------------------------------------------------
// Registre des espaces de travail : { slug de projet → racine } dans userData.
// ---------------------------------------------------------------------------

interface WorkspaceRec {
  root: string;
  // Écritures auto-approuvées pour ce projet (« toujours autoriser »), persistant.
  trusted?: boolean;
  // Segments interdits additionnels, configurés par l'utilisateur dans Paramètres.
  deny?: string[];
}
type WorkspaceMap = Record<string, WorkspaceRec>;

function workspacesFile(): string {
  return join(app.getPath("userData"), "workspaces.json");
}

async function readWorkspaces(): Promise<WorkspaceMap> {
  try {
    const data: unknown = JSON.parse(await readFile(workspacesFile(), "utf-8"));
    return data && typeof data === "object" ? (data as WorkspaceMap) : {};
  } catch {
    return {};
  }
}

async function writeWorkspaces(map: WorkspaceMap): Promise<void> {
  const file = workspacesFile();
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(map, null, 2), "utf-8");
  await rename(tmp, file);
}

async function recFor(slug: string): Promise<WorkspaceRec | null> {
  return (await readWorkspaces())[slug] ?? null;
}

/** Dossier de journaux de l'app (y vit le journal d'activité fichier). */
function logsDir(): string {
  return join(app.getPath("userData"), "logs");
}

/** Journalise une opération mutante (best-effort). */
async function logActivity(
  slug: string,
  op: ActivityOp,
  relPath: string,
  ok: boolean,
): Promise<void> {
  await appendActivityLog(logsDir(), formatActivityLine(slug, op, relPath, ok));
}

/** Charge et compile le `.gitignore` de la racine (vide si absent). */
async function loadGitignore(root: string): Promise<GitignoreRule[]> {
  try {
    return parseGitignore(await readFile(join(root, ".gitignore"), "utf-8"));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Garde lien symbolique (async) : le chemin réel du dossier parent doit rester
// sous le chemin réel de la racine. Complète la garde lexicale.
// ---------------------------------------------------------------------------

async function realWithinRoot(root: string, abs: string, parentOnly: boolean): Promise<boolean> {
  try {
    const realRoot = await realpath(root);
    const target = parentOnly ? dirname(abs) : abs;
    const realTarget = await realpath(target);
    const rel = relative(realRoot, realTarget);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  } catch {
    // La cible (ou un parent) n'existe pas encore : on s'appuie sur la garde lexicale.
    return true;
  }
}

/** Résout + vérifie (lexical puis réel). `mustExist` choisit la cible du realpath. */
async function safeResolve(
  slug: string,
  relPath: string,
  parentOnly: boolean,
): Promise<{ root: string; abs: string } | { error: string }> {
  const rec = await recFor(slug);
  if (!rec?.root) return { error: "Aucun dossier n'est associé à ce projet." };
  const root = rec.root;
  const abs = resolveWithinRoot(root, relPath, rec.deny ?? []);
  if (!abs) return { error: `Chemin refusé (hors du dossier ou interdit) : ${relPath}` };
  if (!(await realWithinRoot(root, abs, parentOnly))) {
    return { error: `Chemin refusé (lien hors du dossier) : ${relPath}` };
  }
  return { root, abs };
}

// ---------------------------------------------------------------------------
// Exécuteurs confinés.
// ---------------------------------------------------------------------------

async function listDir(slug: string, relDir: string): Promise<OpResult> {
  const r = await safeResolve(slug, relDir || "", false);
  if ("error" in r) return fail(r.error);
  const rec = await recFor(slug);
  const extraDeny = rec?.deny ?? [];
  const rules = await loadGitignore(r.root);
  try {
    const dirents = await readdir(r.abs, { withFileTypes: true });
    const entries: { name: string; type: "file" | "dir"; size: number }[] = [];
    for (const d of dirents) {
      if (isDeniedSegment(d.name, extraDeny)) continue;
      // Respect du .gitignore du projet : on n'expose pas les fichiers ignorés.
      if (isIgnored(relative(r.root, join(r.abs, d.name)), d.isDirectory(), rules)) continue;
      if (entries.length >= MAX_LIST_ENTRIES) break;
      const type = d.isDirectory() ? "dir" : "file";
      let size = 0;
      if (type === "file") {
        try {
          size = (await stat(join(r.abs, d.name))).size;
        } catch {
          /* entrée illisible : taille 0 */
        }
      }
      entries.push({ name: d.name, type, size });
    }
    entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
    return { ok: true, entries };
  } catch {
    return fail(`Dossier illisible : ${relDir || "."}`);
  }
}

async function readWsFile(slug: string, relPath: string): Promise<OpResult> {
  const r = await safeResolve(slug, relPath, false);
  if ("error" in r) return fail(r.error);
  try {
    const info = await stat(r.abs);
    if (!info.isFile()) return fail(`Pas un fichier : ${relPath}`);
    if (info.size > MAX_READ_BYTES) {
      return fail(`Fichier trop volumineux (${info.size} o > ${MAX_READ_BYTES} o) : ${relPath}`);
    }
    const content = await readFile(r.abs, "utf-8");
    if (looksBinary(content)) return fail(`Fichier binaire non pris en charge : ${relPath}`);
    return { ok: true, content };
  } catch {
    return fail(`Fichier illisible : ${relPath}`);
  }
}

async function writeWsFile(slug: string, relPath: string, content: string): Promise<OpResult> {
  if (typeof content !== "string") return fail("Contenu invalide.");
  if (Buffer.byteLength(content, "utf-8") > MAX_WRITE_BYTES) {
    return fail(`Contenu trop volumineux (> ${MAX_WRITE_BYTES} o).`);
  }
  // On vérifie le parent (le fichier peut être nouveau).
  const r = await safeResolve(slug, relPath, true);
  if ("error" in r) return fail(r.error);
  try {
    await mkdir(dirname(r.abs), { recursive: true });
    const tmp = `${r.abs}.tmp-${process.pid}`;
    await writeFile(tmp, content, "utf-8");
    await rename(tmp, r.abs); // écriture atomique
    return { ok: true, bytes: Buffer.byteLength(content, "utf-8") };
  } catch {
    return fail(`Écriture impossible : ${relPath}`);
  }
}

async function editWsFile(
  slug: string,
  relPath: string,
  oldStr: string,
  newStr: string,
  replaceAll = false,
): Promise<OpResult> {
  if (typeof oldStr !== "string" || typeof newStr !== "string" || oldStr.length === 0) {
    return fail("Paramètres d'édition invalides (oldStr vide ?).");
  }
  const read = await readWsFile(slug, relPath);
  if (!read.ok) return read;
  const content = read["content"] as string;
  const occurrences = content.split(oldStr).length - 1;
  if (occurrences === 0) return fail(`Texte à remplacer introuvable dans ${relPath}.`);
  if (occurrences > 1 && !replaceAll) {
    return fail(`Texte ambigu (${occurrences} occurrences) dans ${relPath} ; précisez ou activez replaceAll.`);
  }
  const updated = replaceAll ? content.split(oldStr).join(newStr) : content.replace(oldStr, newStr);
  const written = await writeWsFile(slug, relPath, updated);
  if (!written.ok) return written;
  return { ok: true, replacements: replaceAll ? occurrences : 1 };
}

async function deleteWsFile(slug: string, relPath: string): Promise<OpResult> {
  const r = await safeResolve(slug, relPath, true);
  if ("error" in r) return fail(r.error);
  try {
    const info = await lstat(r.abs);
    await rm(r.abs, { recursive: info.isDirectory(), force: false });
    return { ok: true };
  } catch {
    return fail(`Suppression impossible : ${relPath}`);
  }
}

// ---------------------------------------------------------------------------
// IPC. Les lectures/écritures réelles restent côté main ; l'approbation vit côté
// renderer (phase 3). Ici, pas d'UI : juste l'exécution confinée.
// ---------------------------------------------------------------------------

export function registerWorkspaceIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle("workspace:choose", async (_e, slug: string): Promise<WorkspaceRec | null> => {
    const win = getWindow();
    const options = { properties: ["openDirectory" as const, "createDirectory" as const] };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    const root = result.filePaths[0];
    const map = await readWorkspaces();
    // Réassocier un dossier conserve les réglages (confiance, denylist) du projet.
    map[slug] = { ...(map[slug] ?? {}), root };
    await writeWorkspaces(map);
    return map[slug];
  });

  ipcMain.handle("workspace:get", async (_e, slug: string): Promise<WorkspaceRec | null> => {
    const rec = await recFor(slug);
    return rec?.root ? { root: rec.root, trusted: Boolean(rec.trusted), deny: rec.deny ?? [] } : null;
  });

  // Confiance persistante (« toujours autoriser les écritures dans ce projet »).
  ipcMain.handle("workspace:trust", async (_e, slug: string, trusted: boolean): Promise<void> => {
    const map = await readWorkspaces();
    if (map[slug]) {
      map[slug].trusted = Boolean(trusted);
      await writeWorkspaces(map);
    }
  });

  // Denylist additionnelle configurable (segments exacts), bornée.
  ipcMain.handle("workspace:setDeny", async (_e, slug: string, deny: string[]): Promise<void> => {
    const map = await readWorkspaces();
    if (map[slug]) {
      map[slug].deny = Array.isArray(deny)
        ? [...new Set(deny.map((d) => String(d).trim()).filter(Boolean))].slice(0, 100)
        : [];
      await writeWorkspaces(map);
    }
  });

  // Journal d'activité fichier (lecture des dernières opérations mutantes).
  ipcMain.handle("workspace:activity", (_e, max?: number) =>
    readActivityLog(logsDir(), typeof max === "number" && max > 0 ? Math.min(max, 500) : 50),
  );

  ipcMain.handle("workspace:clear", async (_e, slug: string): Promise<void> => {
    const map = await readWorkspaces();
    if (slug in map) {
      delete map[slug];
      await writeWorkspaces(map);
    }
  });

  ipcMain.handle("workspace:list", (_e, slug: string, relDir = "") => listDir(slug, relDir));
  ipcMain.handle("workspace:read", (_e, slug: string, relPath: string) => readWsFile(slug, relPath));
  ipcMain.handle(
    "workspace:write",
    async (_e, slug: string, relPath: string, content: string): Promise<OpResult> => {
      const res = await writeWsFile(slug, relPath, content);
      await logActivity(slug, "write", relPath, res.ok);
      return res;
    },
  );
  ipcMain.handle(
    "workspace:edit",
    async (
      _e,
      slug: string,
      relPath: string,
      oldStr: string,
      newStr: string,
      replaceAll?: boolean,
    ): Promise<OpResult> => {
      const res = await editWsFile(slug, relPath, oldStr, newStr, replaceAll ?? false);
      await logActivity(slug, "edit", relPath, res.ok);
      return res;
    },
  );
  ipcMain.handle(
    "workspace:delete",
    async (_e, slug: string, relPath: string): Promise<OpResult> => {
      const res = await deleteWsFile(slug, relPath);
      await logActivity(slug, "delete", relPath, res.ok);
      return res;
    },
  );
}
