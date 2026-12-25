import { type ReactNode, useEffect, useRef } from "react";
import { observer } from "mobx-react-lite";
import {
  BarChart3,
  FileText,
  FolderOpen,
  Library,
  LogOut,
  Palette,
  UserRound,
  X,
} from "lucide-react";

import { AppearancePanel } from "@/components/settings/AppearancePanel";
import { DecisionsPanel } from "@/components/settings/DecisionsPanel";
import { KnowledgePanel } from "@/components/settings/KnowledgePanel";
import { ProfilePanel } from "@/components/settings/ProfilePanel";
import { UsagePanel } from "@/components/settings/UsagePanel";
import { WorkspacePanel } from "@/components/settings/WorkspacePanel";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";
import type { SettingsTab } from "@/stores/UiStore";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';

interface TabDef {
  key: SettingsTab;
  label: string;
  description: string;
  icon: typeof UserRound;
  perm?: string;
  desktopOnly?: boolean; // onglet réservé à l'app de bureau (espace de travail)
  render: () => ReactNode;
}

const TABS: TabDef[] = [
  {
    key: "profile",
    label: "Mon profil",
    description: "Vos informations de compte, rôles et sécurité.",
    icon: UserRound,
    render: () => <ProfilePanel />,
  },
  {
    key: "appearance",
    label: "Apparence",
    description: "Thème clair, sombre ou automatique.",
    icon: Palette,
    render: () => <AppearancePanel />,
  },
  {
    key: "usage",
    label: "Ma consommation",
    description: "Vos tokens LLM consommés via Architecto.",
    icon: BarChart3,
    perm: "app:use",
    render: () => <UsagePanel />,
  },
  {
    key: "knowledge",
    label: "Base de connaissances",
    description: "Ancre les réponses de l'agent sur tes documents (RAG).",
    icon: Library,
    perm: "knowledge:read",
    render: () => <KnowledgePanel />,
  },
  {
    key: "decisions",
    label: "Décisions",
    description: "Les ADR mémorisés par l'agent, regroupés par projet.",
    icon: FileText,
    perm: "memory:read",
    render: () => <DecisionsPanel />,
  },
  {
    key: "workspace",
    label: "Espace de travail",
    description: "Le dossier de projet où l'agent lit et écrit, et son activité.",
    icon: FolderOpen,
    desktopOnly: true,
    render: () => <WorkspacePanel />,
  },
];

export const SettingsModal = observer(function SettingsModal() {
  const { ui, auth, permissions, workspace } = useStores();
  const dialogRef = useRef<HTMLDivElement>(null);

  const open = ui.settingsOpen;
  const close = () => ui.closeSettings();

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        return;
      }
      if (e.key !== "Tab") return;
      const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previouslyFocused?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const tabs = TABS.filter(
    (t) => (!t.perm || permissions.can(t.perm)) && (!t.desktopOnly || workspace.available),
  );
  const active = tabs.find((t) => t.key === ui.settingsTab) ?? tabs[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={close}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex h-[80vh] max-h-[640px] w-full max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Paramètres"
      >
        {/* Navigation */}
        <nav className="flex w-56 shrink-0 flex-col gap-1 border-r border-border bg-sidebar p-2">
          <div className="px-2.5 pb-1 pt-2 text-sm font-semibold">Paramètres</div>
          {tabs.map((t) => {
            const Icon = t.icon;
            const isActive = t.key === active?.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => ui.setSettingsTab(t.key)}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                  isActive
                    ? "bg-accent font-medium text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}

          {/* Déconnexion épinglée en bas (en dev, sans effet : pas de session) */}
          <button
            type="button"
            onClick={() => {
              permissions.reset();
              void auth.logout();
              ui.closeSettings();
            }}
            className="mt-auto flex items-center gap-2.5 rounded-lg border-t border-border/60 px-2.5 py-2 pt-3 text-sm text-muted-foreground transition-colors hover:text-destructive"
          >
            <LogOut className="size-4 shrink-0" />
            <span className="truncate">Se déconnecter</span>
            {!auth.enabled && (
              <span className="ml-auto rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                dev
              </span>
            )}
          </button>
        </nav>

        {/* Contenu */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold">{active?.label}</h2>
              {active?.description && (
                <p className="mt-0.5 text-sm text-muted-foreground">{active.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Fermer"
              className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="scrollbar-thin flex-1 overflow-y-auto p-5">{active?.render()}</div>
        </div>
      </div>
    </div>
  );
});
