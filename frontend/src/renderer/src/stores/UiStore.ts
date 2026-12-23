import { makeAutoObservable, reaction } from "mobx";

const KEY = "architecto.sidebarOpen";

export class UiStore {
  sidebarOpen = true;
  knowledgeOpen = false;
  decisionsOpen = false;
  usageOpen = false;
  profileOpen = false;

  constructor() {
    const saved = localStorage.getItem(KEY);
    if (saved === "false") this.sidebarOpen = false;

    makeAutoObservable(this);

    reaction(
      () => this.sidebarOpen,
      (open) => localStorage.setItem(KEY, String(open)),
    );
  }

  toggleSidebar(): void {
    this.sidebarOpen = !this.sidebarOpen;
  }

  openKnowledge(): void {
    this.knowledgeOpen = true;
  }

  closeKnowledge(): void {
    this.knowledgeOpen = false;
  }

  openDecisions(): void {
    this.decisionsOpen = true;
  }

  closeDecisions(): void {
    this.decisionsOpen = false;
  }

  openUsage(): void {
    this.usageOpen = true;
  }

  closeUsage(): void {
    this.usageOpen = false;
  }

  openProfile(): void {
    this.profileOpen = true;
  }

  closeProfile(): void {
    this.profileOpen = false;
  }
}
