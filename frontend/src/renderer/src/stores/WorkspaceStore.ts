import { makeAutoObservable, runInAction } from "mobx";

// Espace de travail = dossier local associé à un projet (slug). L'exécution réelle
// des opérations fichier vit dans le main process (confinée à la racine) ; ce store
// ne gère que l'association dossier↔projet et expose la racine à l'UI.

export interface WorkspaceOk {
  ok: true;
  [k: string]: unknown;
}
export interface WorkspaceErr {
  ok: false;
  error: string;
}
export type WorkspaceOp = WorkspaceOk | WorkspaceErr;

interface WorkspaceBridge {
  choose(slug: string): Promise<{ root: string } | null>;
  get(slug: string): Promise<{ root: string } | null>;
  clear(slug: string): Promise<void>;
  list(slug: string, relDir?: string): Promise<WorkspaceOp>;
  read(slug: string, relPath: string): Promise<WorkspaceOp>;
  write(slug: string, relPath: string, content: string): Promise<WorkspaceOp>;
  edit(
    slug: string,
    relPath: string,
    oldStr: string,
    newStr: string,
    replaceAll?: boolean,
  ): Promise<WorkspaceOp>;
  delete(slug: string, relPath: string): Promise<WorkspaceOp>;
}

/** Pont workspace exposé par le preload Electron (absent en dev navigateur / tests). */
function bridge(): WorkspaceBridge | undefined {
  return (globalThis as { api?: { workspace?: WorkspaceBridge } }).api?.workspace;
}

export class WorkspaceStore {
  /** Cache slug de projet → racine associée. */
  roots: Record<string, string> = {};
  /** Projets « de confiance » : écritures auto-approuvées (session courante). */
  trusted: Record<string, boolean> = {};

  constructor() {
    makeAutoObservable(this);
  }

  /** Le projet est-il de confiance (écritures sans redemander) ? */
  isTrusted(slug: string): boolean {
    return Boolean(this.trusted[slug]);
  }

  /** Marque un projet de confiance (bouton « Toujours autoriser »). */
  trust(slug: string): void {
    if (slug) this.trusted[slug] = true;
  }

  /** L'association de dossier est-elle disponible (app Electron) ? */
  get available(): boolean {
    return bridge() !== undefined;
  }

  /** Racine associée à un projet, le cas échéant. */
  rootFor(slug: string): string | undefined {
    return this.roots[slug];
  }

  /** Recharge depuis le main process l'association d'un projet. */
  async refresh(slug: string): Promise<void> {
    const b = bridge();
    if (!b || !slug) return;
    const rec = await b.get(slug);
    runInAction(() => {
      if (rec) this.roots[slug] = rec.root;
      else delete this.roots[slug];
    });
  }

  /** Ouvre le sélecteur natif de dossier et associe le choix au projet. */
  async choose(slug: string): Promise<void> {
    const b = bridge();
    if (!b || !slug) return;
    const rec = await b.choose(slug);
    runInAction(() => {
      if (rec) this.roots[slug] = rec.root;
    });
  }

  /** Dissocie le dossier du projet (coupe l'accès). */
  async clear(slug: string): Promise<void> {
    const b = bridge();
    if (!b || !slug) return;
    await b.clear(slug);
    runInAction(() => {
      delete this.roots[slug];
    });
  }

  /**
   * Exécute une opération fichier confinée (utilisée par la boucle d'outils de
   * l'agent, phase 3). Renvoie un résultat structuré même hors Electron.
   */
  async run(
    op: "list" | "read" | "write" | "edit" | "delete",
    slug: string,
    args: Record<string, unknown>,
  ): Promise<WorkspaceOp> {
    const b = bridge();
    if (!b) return { ok: false, error: "Espace de travail indisponible (hors application)." };
    try {
      switch (op) {
        case "list":
          return await b.list(slug, String(args["path"] ?? ""));
        case "read":
          return await b.read(slug, String(args["path"] ?? ""));
        case "write":
          return await b.write(slug, String(args["path"] ?? ""), String(args["content"] ?? ""));
        case "edit":
          return await b.edit(
            slug,
            String(args["path"] ?? ""),
            String(args["old"] ?? ""),
            String(args["new"] ?? ""),
            Boolean(args["replaceAll"] ?? false),
          );
        case "delete":
          return await b.delete(slug, String(args["path"] ?? ""));
        default:
          return { ok: false, error: `Opération inconnue : ${String(op)}` };
      }
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }
}
