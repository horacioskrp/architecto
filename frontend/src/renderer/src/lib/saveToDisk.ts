import { sanitizeFilename } from "@/lib/exportFile";

export interface SaveResult {
  saved: boolean;
  path?: string;
}

interface FsBridge {
  saveFile: (opts: { suggestedName: string; content: string }) => Promise<SaveResult>;
}

/** Pont fs exposé par le preload Electron (absent en dev navigateur / tests). */
function fsBridge(): FsBridge | undefined {
  return (globalThis as { api?: { fs?: FsBridge } }).api?.fs;
}

/** Indique si l'écriture de fichier est disponible (app Electron). */
export function canSaveToDisk(): boolean {
  return fsBridge() !== undefined;
}

/**
 * Propose d'enregistrer `content` dans un fichier via le dialogue natif « Enregistrer sous… ».
 * Renvoie `{ saved: false }` si le pont est absent ou si l'utilisateur annule.
 */
export async function saveToDisk(suggestedName: string, content: string): Promise<SaveResult> {
  const bridge = fsBridge();
  if (!bridge) return { saved: false };
  try {
    return await bridge.saveFile({ suggestedName: sanitizeFilename(suggestedName), content });
  } catch {
    return { saved: false };
  }
}
