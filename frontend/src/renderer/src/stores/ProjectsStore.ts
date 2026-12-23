import { makeAutoObservable, runInAction } from "mobx";

import { type DecisionProject, listDecisionProjects } from "@/api/client";

/**
 * Liste des projets connus (mémoire long terme), servie par `GET /memory/projects`.
 * Alimente le sélecteur de projet du composer : on suggère les projets existants
 * tout en laissant saisir un nouveau slug.
 */
export class ProjectsStore {
  projects: DecisionProject[] = [];
  loaded = false;
  loading = false;

  constructor() {
    makeAutoObservable(this);
  }

  /** Charge la liste une fois (idempotent ; rechargeable après ouverture). */
  async load(): Promise<void> {
    if (this.loading) return;
    runInAction(() => {
      this.loading = true;
    });
    try {
      const projects = await listDecisionProjects();
      runInAction(() => {
        this.projects = projects;
      });
    } catch {
      /* liste indisponible : le champ reste utilisable en saisie libre */
    } finally {
      runInAction(() => {
        this.loaded = true;
        this.loading = false;
      });
    }
  }

  /** Projets dont le slug ou le nom contient `query` (insensible à la casse). */
  match(query: string): DecisionProject[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.projects;
    return this.projects.filter(
      (p) => p.slug.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
    );
  }

  /** Le slug correspond-il exactement à un projet existant ? */
  exists(slug: string): boolean {
    const s = slug.trim();
    return s !== "" && this.projects.some((p) => p.slug === s);
  }
}
