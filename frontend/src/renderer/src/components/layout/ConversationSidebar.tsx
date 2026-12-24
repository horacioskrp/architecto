import type { ReactNode } from "react";
import { observer } from "mobx-react-lite";
import { BarChart3, FileText, Library, LogOut, PanelLeftClose, Plus, Trash2 } from "lucide-react";

import { Avatar, Wordmark } from "@/components/layout/Brand";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { groupConversationsByDate } from "@/lib/conversationGroups";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";

export const ConversationSidebar = observer(function ConversationSidebar() {
  const { auth, chat, ui, permissions } = useStores();
  const groups = groupConversationsByDate(chat.conversations);
  const accountName = auth.profile?.name ?? auth.profile?.username ?? "Mon compte";

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border/60 bg-sidebar">
      {/* En-tête : wordmark + repli */}
      <div className="flex items-center justify-between px-3 py-3">
        <Wordmark />
        <button
          type="button"
          onClick={() => ui.toggleSidebar()}
          className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          title="Fermer la barre latérale"
          aria-label="Fermer la barre latérale"
        >
          <PanelLeftClose className="size-4" />
        </button>
      </div>

      {/* Nouvelle conversation */}
      <div className="px-3 pb-1">
        <button
          type="button"
          onClick={() => chat.newConversation()}
          className="group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-clay transition-colors hover:bg-accent"
        >
          <span className="flex size-5 items-center justify-center rounded-md bg-clay/15 text-clay transition-colors group-hover:bg-clay group-hover:text-clay-foreground">
            <Plus className="size-3.5" />
          </span>
          Nouvelle conversation
        </button>
      </div>

      {/* Liste des conversations, groupée par date */}
      <nav className="scrollbar-thin mt-1 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map((group) => (
          <div key={group.label} className="mb-2">
            <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
              {group.label}
            </div>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((c) => (
                <li key={c.id}>
                  <div
                    className={cn(
                      "group flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm transition-colors",
                      c.id === chat.activeId
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => chat.selectConversation(c.id)}
                      className="flex min-w-0 flex-1 flex-col items-start text-left"
                      title={c.title}
                    >
                      <span className="w-full truncate">{c.title}</span>
                      {c.project && (
                        <span className="w-full truncate text-[11px] text-muted-foreground/80">
                          {c.project}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="Supprimer la conversation"
                      onClick={() => chat.deleteConversation(c.id)}
                      className="shrink-0 rounded p-1 text-muted-foreground opacity-0 transition hover:text-destructive focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {/* Espace de travail */}
      {(permissions.can("knowledge:read") ||
        permissions.can("memory:read") ||
        permissions.can("app:use")) && (
        <div className="px-2 pt-2">
          <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
            Espace de travail
          </div>
          <div className="flex flex-col">
            {permissions.can("knowledge:read") && (
              <WorkspaceItem
                icon={<Library className="size-4" />}
                label="Base de connaissances"
                title="Gérer les documents de la base de connaissances"
                onClick={() => ui.openKnowledge()}
              />
            )}
            {permissions.can("memory:read") && (
              <WorkspaceItem
                icon={<FileText className="size-4" />}
                label="Décisions"
                title="Consulter les décisions d'architecture mémorisées"
                onClick={() => ui.openDecisions()}
              />
            )}
            {permissions.can("app:use") && (
              <WorkspaceItem
                icon={<BarChart3 className="size-4" />}
                label="Ma consommation"
                title="Voir ma consommation de tokens"
                onClick={() => ui.openUsage()}
              />
            )}
          </div>
        </div>
      )}

      {/* Rangée compte + thème */}
      <div className="mt-2 flex items-center gap-1 border-t border-border/60 p-2">
        {permissions.can("app:use") && (
          <button
            type="button"
            onClick={() => ui.openProfile()}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-accent"
            title="Mon profil et ma sécurité"
          >
            <Avatar label={accountName} variant="clay" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium text-foreground">{accountName}</span>
              <span className="truncate text-[11px] text-muted-foreground">Profil & sécurité</span>
            </span>
          </button>
        )}
        <div className="flex shrink-0 items-center">
          <ThemeToggle />
          {auth.enabled && auth.authenticated && (
            <button
              type="button"
              onClick={() => {
                permissions.reset();
                void auth.logout();
              }}
              className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Se déconnecter"
              aria-label="Se déconnecter"
            >
              <LogOut className="size-4" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
});

function WorkspaceItem({
  icon,
  label,
  title,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  title: string;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      {icon}
      {label}
    </button>
  );
}
