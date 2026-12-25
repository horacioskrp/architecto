// Helpers purs pour l'export d'artefacts vers un fichier : déduction du nom et de
// l'extension, nettoyage. Aucune I/O ici (testable) — l'écriture passe par le pont
// IPC (voir lib/saveToDisk.ts + main/index.ts).

/** Langage de bloc de code → extension de fichier. */
const EXT_BY_LANG: Record<string, string> = {
  sql: "sql",
  mermaid: "mmd",
  md: "md",
  markdown: "md",
  js: "js",
  javascript: "js",
  jsx: "jsx",
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  py: "py",
  python: "py",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  ini: "ini",
  xml: "xml",
  html: "html",
  css: "css",
  scss: "scss",
  bash: "sh",
  sh: "sh",
  shell: "sh",
  java: "java",
  go: "go",
  rust: "rs",
  rs: "rs",
  c: "c",
  cpp: "cpp",
  cs: "cs",
  csharp: "cs",
  php: "php",
  ruby: "rb",
  rb: "rb",
  dockerfile: "dockerfile",
};

/** Noms de fichiers « parlants » pour quelques langages courants. */
const NICE_NAME_BY_LANG: Record<string, string> = {
  sql: "schema.sql",
  mermaid: "diagram.mmd",
  md: "document.md",
  markdown: "document.md",
  json: "data.json",
  yaml: "config.yaml",
  yml: "config.yaml",
  dockerfile: "Dockerfile",
};

/** Extension déduite d'un langage de bloc (txt par défaut). */
export function extensionForLang(lang: string): string {
  return EXT_BY_LANG[lang.trim().toLowerCase()] ?? "txt";
}

/** Nom de fichier suggéré pour un bloc de code, selon son langage. */
export function filenameForCodeBlock(lang: string): string {
  const key = lang.trim().toLowerCase();
  return NICE_NAME_BY_LANG[key] ?? `code.${extensionForLang(key)}`;
}

/** Slug ASCII minuscule, séparé par des tirets, borné en longueur. */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // enlève les diacritiques
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Nom `.md` suggéré pour une réponse : à partir de son 1er titre, sinon générique. */
export function filenameForMessage(content: string): string {
  const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m.exec(content);
  const slug = heading ? slugify(heading[1]) : "";
  return slug ? `${slug}.md` : "reponse.md";
}

/**
 * Nettoie un nom de fichier (filet de sécurité) : retire les séparateurs de chemin
 * et caractères interdits, borne la longueur, garantit un nom non vide.
 */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-") // caractères interdits / de contrôle
    .replace(/\s+/g, " ")
    .replace(/-{2,}/g, "-") // pas de tirets répétés
    .replace(/^[-.\s]+/, "") // pas de point/tiret/espace en tête (anti « ../ »)
    .replace(/[-\s]+$/, "") // ni en fin
    .slice(0, 120);
  return cleaned || "export.txt";
}
