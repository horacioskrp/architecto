import { setUnauthorizedHandler } from "@/api/client";
import { AuthStore } from "@/stores/AuthStore";
import { ChatStore } from "@/stores/ChatStore";
import { DecisionsStore } from "@/stores/DecisionsStore";
import { KnowledgeStore } from "@/stores/KnowledgeStore";
import { PermissionsStore } from "@/stores/PermissionsStore";
import { ProjectsStore } from "@/stores/ProjectsStore";
import { ThemeStore } from "@/stores/ThemeStore";
import { UiStore } from "@/stores/UiStore";
import { UsageStore } from "@/stores/UsageStore";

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

    // Une requête 401 (session expirée/révoquée) renvoie l'app au login et
    // réinitialise les permissions, rechargées à la reconnexion.
    setUnauthorizedHandler(() => {
      this.auth.markExpired();
      this.permissions.reset();
    });
  }
}
