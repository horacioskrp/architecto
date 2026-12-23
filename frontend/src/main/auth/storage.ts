// Persistance chiffrée de la session (jetons) hors du renderer.
// Les jetons sont chiffrés par `safeStorage` (clé gérée par l'OS : Keychain
// macOS, DPAPI Windows, trousseau/libsecret Linux) et écrits dans `userData`.
// Si le chiffrement n'est pas disponible, on ne persiste rien (repli : session
// en mémoire uniquement, comportement d'avant).
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { app, safeStorage } from "electron";

import type { TokenSet } from "./oidc";

/** Store de jetons (injectable pour les tests). */
export interface TokenStore {
  load(): TokenSet | null;
  save(tokens: TokenSet): void;
  clear(): void;
}

/** Store chiffré adossé à `safeStorage` + un fichier dans `userData`. */
export class SafeStorageTokenStore implements TokenStore {
  private file(): string {
    return join(app.getPath("userData"), "session.bin");
  }

  load(): TokenSet | null {
    if (!safeStorage.isEncryptionAvailable()) return null;
    try {
      const json = safeStorage.decryptString(readFileSync(this.file()));
      const parsed = JSON.parse(json) as TokenSet;
      // Un refresh token suffit à restaurer une session utilisable.
      return parsed?.refreshToken || parsed?.accessToken ? parsed : null;
    } catch {
      return null; // fichier absent, illisible, ou clé de déchiffrement changée
    }
  }

  save(tokens: TokenSet): void {
    if (!safeStorage.isEncryptionAvailable()) return;
    try {
      writeFileSync(this.file(), safeStorage.encryptString(JSON.stringify(tokens)));
    } catch {
      /* best-effort : l'absence de persistance ne doit pas casser l'auth */
    }
  }

  clear(): void {
    try {
      rmSync(this.file(), { force: true });
    } catch {
      /* ignore */
    }
  }
}
