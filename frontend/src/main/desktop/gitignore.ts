// Respect d'un `.gitignore` pour le listage de l'espace de travail : on n'expose
// pas à l'agent les fichiers que le projet ignore (artefacts de build, caches,
// secrets locaux…). Sous-ensemble volontairement simple et prévisible du format
// Git, suffisant pour filtrer un listage ; ce n'est PAS une implémentation
// complète de gitignore.
//
// Pris en charge : commentaires (`#`), lignes vides, ancrage racine (`/foo`),
// motifs dossier (`foo/`), jokers `*` (hors `/`) et `**`, correspondance par nom
// de base quand le motif ne contient pas de `/`.
// NON pris en charge : négation (`!`), classes `[...]`, `.gitignore` imbriqués,
// `\` d'échappement. Une règle non reconnue est ignorée (jamais d'exception).

export interface GitignoreRule {
  re: RegExp;
  dirOnly: boolean;
}

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.startsWith("/");
  const body = anchored ? pattern.slice(1) : pattern;
  // Échappe les métacaractères regex, puis réintroduit les jokers gitignore.
  let re = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "*") {
      if (body[i + 1] === "*") {
        re += ".*"; // `**` traverse les dossiers
        i++;
        if (body[i + 1] === "/") i++; // `**/` : avale le séparateur suivant
      } else {
        re += "[^/]*"; // `*` ne traverse pas `/`
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(c)) {
      re += `\\${c}`;
    } else {
      re += c;
    }
  }
  // Motif sans `/` interne → correspond au nom de base à n'importe quelle profondeur.
  const hasSlash = body.replace(/\/$/, "").includes("/");
  const prefix = anchored || hasSlash ? "^" : "(^|/)";
  return new RegExp(`${prefix}${re}$`);
}

/** Compile le texte d'un `.gitignore` en règles (lignes non reconnues ignorées). */
export function parseGitignore(text: string): GitignoreRule[] {
  const rules: GitignoreRule[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    const dirOnly = line.endsWith("/");
    const pattern = dirOnly ? line.slice(0, -1) : line;
    if (!pattern) continue;
    try {
      rules.push({ re: patternToRegExp(pattern), dirOnly });
    } catch {
      /* motif non compilable : ignoré */
    }
  }
  return rules;
}

/**
 * Le chemin (relatif à la racine, séparateurs `/`) est-il ignoré ? `isDir`
 * permet aux motifs « dossier » (`foo/`) de ne matcher que les dossiers.
 */
export function isIgnored(relPath: string, isDir: boolean, rules: GitignoreRule[]): boolean {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized) return false;
  return rules.some((rule) => {
    if (rule.dirOnly && !isDir) return false;
    return rule.re.test(normalized);
  });
}
