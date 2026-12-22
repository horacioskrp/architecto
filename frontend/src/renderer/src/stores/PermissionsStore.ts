import { makeAutoObservable, runInAction } from "mobx";

import { fetchMe } from "@/api/client";

/**
 * Permissions corp effectives de l'utilisateur, servies par `GET /api/v1/me`.
 * Pilote le masquage des fonctionnalités dans l'app (chat, connaissances, mémoire).
 *
 * Replis volontairement permissifs pour ne jamais bloquer l'UI à tort :
 * - tant que `/me` n'a pas répondu, `can()` renvoie `true` (évite un clignotement) ;
 * - si `/me` échoue (hors Electron, backend muet), on reste permissif.
 * Le gating ne se *resserre* donc qu'une fois un jeu de permissions restreint reçu.
 */
export class PermissionsStore {
  /** `null` = pas encore chargé ; `"all"` = repli permissif ; sinon ensemble exact. */
  permissions: Set<string> | "all" | null = null;
  roles: string[] = [];
  loading = false;

  constructor() {
    makeAutoObservable(this);
  }

  get ready(): boolean {
    return this.permissions !== null;
  }

  can(perm: string): boolean {
    if (this.permissions === null || this.permissions === "all") return true;
    return this.permissions.has(perm);
  }

  /** Charge les permissions depuis le backend. Idempotent, sûr à rappeler après login. */
  async load(): Promise<void> {
    if (this.loading) return;
    runInAction(() => {
      this.loading = true;
    });
    try {
      const me = await fetchMe();
      runInAction(() => {
        this.permissions = new Set(me.permissions);
        this.roles = me.roles;
      });
    } catch {
      runInAction(() => {
        this.permissions = "all"; // repli permissif : on ne bloque pas l'app
      });
    } finally {
      runInAction(() => {
        this.loading = false;
      });
    }
  }

  /** Réinitialise (déconnexion) : repasse en état « non chargé ». */
  reset(): void {
    this.permissions = null;
    this.roles = [];
  }
}
