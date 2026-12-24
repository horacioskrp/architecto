// Diff ligne à ligne (LCS) pour l'aperçu d'approbation des écritures/éditions.
// Pur et testé ; dimensionné pour des fichiers d'approbation (plafonnés en amont).

export type DiffKind = "add" | "del" | "ctx";
export interface DiffLine {
  type: DiffKind;
  text: string;
}

function splitLines(s: string): string[] {
  return s === "" ? [] : s.split("\n");
}

/**
 * Diff ligne à ligne entre `before` et `after` via la plus longue sous-séquence
 * commune. Renvoie une suite de lignes `ctx` (inchangées), `del` (retirées) et
 * `add` (ajoutées), dans l'ordre d'affichage.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const m = a.length;
  const n = b.length;

  // dp[i][j] = longueur de la LCS de a[i:] et b[j:].
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: "ctx", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "del", text: a[i] });
      i++;
    } else {
      out.push({ type: "add", text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ type: "del", text: a[i++] });
  while (j < n) out.push({ type: "add", text: b[j++] });
  return out;
}

/** Compte les lignes ajoutées / retirées d'un diff (pour l'en-tête de la carte). */
export function diffStats(diff: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diff) {
    if (line.type === "add") added++;
    else if (line.type === "del") removed++;
  }
  return { added, removed };
}
