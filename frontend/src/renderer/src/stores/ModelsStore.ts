import { makeAutoObservable, runInAction } from "mobx";

import { type EnabledModel, fetchModels } from "@/api/client";

/** Clé stable d'un modèle : `"provider:model_id"` (ce que le backend attend). */
export function modelKey(m: Pick<EnabledModel, "provider" | "model_id">): string {
  return `${m.provider}:${m.model_id}`;
}

/**
 * Modèles LLM activés par l'administration (`GET /api/v1/models`) + clé du
 * modèle par défaut. Alimente le sélecteur de modèle du composer. Chargé par
 * l'AuthGate après connexion ; réinitialisé à la déconnexion.
 */
export class ModelsStore {
  models: EnabledModel[] = [];
  default = ""; // clé "provider:model_id" du défaut, ou "" si inconnu
  loaded = false;
  loading = false;

  constructor() {
    makeAutoObservable(this);
  }

  /** Charge la liste une fois (idempotent ; rechargeable après connexion). */
  async load(): Promise<void> {
    if (this.loading) return;
    runInAction(() => {
      this.loading = true;
    });
    try {
      const data = await fetchModels();
      runInAction(() => {
        this.models = data.models ?? [];
        this.default = data.default ?? "";
      });
    } catch {
      /* liste indisponible : le composer retombe sur le défaut backend */
    } finally {
      runInAction(() => {
        this.loaded = true;
        this.loading = false;
      });
    }
  }

  /** Y a-t-il de quoi proposer un choix (au moins 2 modèles activés) ? */
  get hasChoice(): boolean {
    return this.models.length > 1;
  }

  /** Modèle correspondant à une clé, s'il est (encore) activé. */
  find(key: string): EnabledModel | undefined {
    return this.models.find((m) => modelKey(m) === key);
  }

  /** Libellé lisible d'une clé : le libellé du modèle activé, sinon la clé brute. */
  label(key: string): string {
    return this.find(key)?.label ?? key;
  }

  /**
   * Le modèle **effectif** pour un choix donné accepte-t-il des images (vision) ?
   * Résout d'abord le choix vers un modèle activé (ou le défaut), puis lit son flag.
   */
  supportsVision(chosen: string): boolean {
    const key = this.resolve(chosen);
    return Boolean(this.find(key)?.vision);
  }

  /**
   * Clé effective à envoyer pour une conversation : le choix s'il est toujours
   * activé, sinon le défaut, sinon "" (le backend tranche). Jamais un modèle
   * désactivé entre-temps.
   */
  resolve(chosen: string): string {
    if (chosen && this.find(chosen)) return chosen;
    if (this.default && this.find(this.default)) return this.default;
    return "";
  }

  /** Réinitialise (déconnexion). */
  reset(): void {
    this.models = [];
    this.default = "";
    this.loaded = false;
  }
}
