import { makeAutoObservable, reaction } from "mobx";

const KEY = "architecto.sidebarOpen";

export type SettingsTab =
  | "profile"
  | "appearance"
  | "usage"
  | "knowledge"
  | "decisions"
  | "workspace";

export class UiStore {
  sidebarOpen = true;
  settingsOpen = false;
  settingsTab: SettingsTab = "profile";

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

  /** Ouvre le modal unifié « Paramètres » sur un onglet donné. */
  openSettings(tab: SettingsTab = "profile"): void {
    this.settingsTab = tab;
    this.settingsOpen = true;
  }

  closeSettings(): void {
    this.settingsOpen = false;
  }

  setSettingsTab(tab: SettingsTab): void {
    this.settingsTab = tab;
  }

  // Raccourcis conservés (deep-links, anciens appels) → onglet correspondant.
  openProfile(): void {
    this.openSettings("profile");
  }

  openUsage(): void {
    this.openSettings("usage");
  }

  openKnowledge(): void {
    this.openSettings("knowledge");
  }

  openDecisions(): void {
    this.openSettings("decisions");
  }

  openWorkspace(): void {
    this.openSettings("workspace");
  }
}
