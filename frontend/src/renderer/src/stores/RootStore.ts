import { setUnauthorizedHandler } from "@/api/client";
import { AuthStore } from "@/stores/AuthStore";
import { ChatStore } from "@/stores/ChatStore";
import { DecisionsStore } from "@/stores/DecisionsStore";
import { KnowledgeStore } from "@/stores/KnowledgeStore";
import { ModelsStore } from "@/stores/ModelsStore";
import { PermissionsStore } from "@/stores/PermissionsStore";
import { ProjectsStore } from "@/stores/ProjectsStore";
import { ThemeStore } from "@/stores/ThemeStore";
import { UiStore } from "@/stores/UiStore";
import { UsageStore } from "@/stores/UsageStore";
import { WorkspaceStore } from "@/stores/WorkspaceStore";

export class RootStore {
  auth: AuthStore;
  chat: ChatStore;
  theme: ThemeStore;
  ui: UiStore;
  knowledge: KnowledgeStore;
  decisions: DecisionsStore;
  permissions: PermissionsStore;
  usage: UsageStore;
  projects: ProjectsStore;
  models: ModelsStore;
  workspace: WorkspaceStore;

  constructor() {
    this.auth = new AuthStore();
    this.chat = new ChatStore();
    this.theme = new ThemeStore();
    this.ui = new UiStore();
    this.knowledge = new KnowledgeStore();
    this.decisions = new DecisionsStore();
    this.permissions = new PermissionsStore();
    this.usage = new UsageStore();
    this.projects = new ProjectsStore();
    this.models = new ModelsStore();
    this.workspace = new WorkspaceStore();
    // La boucle d'outils du chat exécute les opérations fichier via l'espace de travail.
    this.chat.setWorkspace(this.workspace);

    // Une requête 401 (session expirée/révoquée) renvoie l'app au login et
    // réinitialise les permissions, rechargées à la reconnexion.
    setUnauthorizedHandler(() => {
      this.auth.markExpired();
      this.permissions.reset();
      this.models.reset();
    });

    // Actions poussées par le menu natif / deep-link (Electron). Absent hors
    // Electron (navigateur de dev, tests) : simple no-op.
    const bridge = (
      globalThis as {
        api?: { onAppAction?: (cb: (a: { type: string }) => void) => () => void };
      }
    ).api;
    bridge?.onAppAction?.((action) => {
      if (action.type === "new-conversation") this.chat.newConversation();
    });
  }
}
