// Pièces jointes du chat. L'agent (DeepSeek) est **texte seul** : une pièce
// jointe est un fichier texte/code dont le contenu est *replié* dans le message
// envoyé au backend (le champ `message` reste une simple chaîne, aucun changement
// de contrat/OpenAPI). Le message affiché reste propre — les fichiers sont
// présentés sous forme de puces.

import i18n from "@/i18n";
import { localeTag } from "@/i18n";

export interface Attachment {
  name: string;
  size: number; // octets
  content: string;
}

/** Plafond par fichier (128 Ko) — garde le contexte raisonnable. */
export const MAX_FILE_BYTES = 128 * 1024;
/** Plafond cumulé par envoi (512 Ko). */
export const MAX_TOTAL_BYTES = 512 * 1024;

// Extension → langage de bloc de code (pour le repli Markdown côté agent).
const FENCE_LANG: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  cs: "csharp",
  php: "php",
  sql: "sql",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  ini: "ini",
  conf: "ini",
  env: "dotenv",
  xml: "xml",
  html: "html",
  css: "css",
  scss: "scss",
  md: "markdown",
  markdown: "markdown",
  proto: "proto",
  graphql: "graphql",
  gql: "graphql",
  dockerfile: "dockerfile",
  gradle: "groovy",
  tf: "hcl",
};

/** Langage de bloc de code déduit de l'extension (vide si inconnu). */
export function fenceLang(name: string): string {
  const base = name.toLowerCase().split("/").pop() ?? name.toLowerCase();
  if (base === "dockerfile") return "dockerfile";
  const ext = base.includes(".") ? base.split(".").pop()! : "";
  return FENCE_LANG[ext] ?? "";
}

/** Taille lisible, localisée (o/Ko/Mo en fr, B/KB/MB en en). */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} ${i18n.t("chat:bytes.b")}`;
  const nf = new Intl.NumberFormat(localeTag(i18n.language), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (n < 1024 * 1024) return `${nf.format(n / 1024)} ${i18n.t("chat:bytes.kb")}`;
  return `${nf.format(n / (1024 * 1024))} ${i18n.t("chat:bytes.mb")}`;
}

// Barrière de code assez longue pour englober tout contenu (évite qu'un ``` dans
// le fichier casse le bloc).
function fence(content: string): string {
  const longest = (content.match(/`+/g) ?? []).reduce(
    (m, s) => Math.max(m, s.length),
    0,
  );
  return "`".repeat(Math.max(3, longest + 1));
}

/**
 * Replie le texte + les pièces jointes en une seule chaîne pour le backend.
 * Texte vide + pièces jointes → la section seule (reste non vide, min_length=1 OK).
 */
export function foldPayload(text: string, attachments: Attachment[]): string {
  const body = text.trim();
  if (attachments.length === 0) return body;
  const blocks = attachments
    .map((a) => {
      const f = fence(a.content);
      return `--- ${a.name} ---\n${f}${fenceLang(a.name)}\n${a.content}\n${f}`;
    })
    .join("\n\n");
  const section = `===== Pièces jointes =====\n\n${blocks}`;
  return body ? `${body}\n\n${section}` : section;
}

// Un contenu est « binaire » s'il porte un octet NUL ou trop de caractères de
// remplacement (�, issus d'un décodage UTF-8 d'octets binaires).
function looksBinary(content: string): boolean {
  if (content.includes("\u0000")) return true;
  const replacements = (content.match(/\uFFFD/g) ?? []).length;
  return content.length > 0 && replacements / content.length > 0.1;
}

export interface ReadResult {
  accepted: Attachment[];
  rejected: { name: string; reason: string }[];
}

/**
 * Lit des fichiers en pièces jointes texte, en écartant :
 * trop gros (> MAX_FILE_BYTES), binaires, doublons de nom, et ceux qui feraient
 * dépasser le plafond cumulé (en tenant compte de `existing`).
 */
export async function readAttachments(
  files: File[],
  existing: Attachment[],
): Promise<ReadResult> {
  const accepted: Attachment[] = [];
  const rejected: { name: string; reason: string }[] = [];
  let total = existing.reduce((s, a) => s + a.size, 0);
  const taken = new Set(existing.map((a) => a.name));

  for (const file of files) {
    const name = file.name;
    if (taken.has(name)) {
      rejected.push({ name, reason: i18n.t("chat:attachment.reason.duplicate") });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      rejected.push({
        name,
        reason: i18n.t("chat:attachment.reason.tooLarge", { max: formatBytes(MAX_FILE_BYTES) }),
      });
      continue;
    }
    if (total + file.size > MAX_TOTAL_BYTES) {
      rejected.push({ name, reason: i18n.t("chat:attachment.reason.totalLimit") });
      continue;
    }
    let content: string;
    try {
      content = await file.text();
    } catch {
      rejected.push({ name, reason: i18n.t("chat:attachment.reason.readError") });
      continue;
    }
    if (looksBinary(content)) {
      rejected.push({ name, reason: i18n.t("chat:attachment.reason.binary") });
      continue;
    }
    const attachment: Attachment = { name, size: file.size, content };
    accepted.push(attachment);
    taken.add(name);
    total += file.size;
  }

  return { accepted, rejected };
}
