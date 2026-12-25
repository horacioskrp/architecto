import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { ChevronsUpDown, Plus, Trash2 } from "lucide-react";

import { AccountMenu } from "@/components/layout/AccountMenu";
import { Avatar } from "@/components/layout/Brand";
import { groupConversationsByDate } from "@/lib/conversationGroups";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";
import type { SettingsTab } from "@/stores/UiStore";

export const ConversationSidebar = observer(function ConversationSidebar() {
  const { t } = useTranslation("layout");
  const { auth, chat, ui, permissions } = useStores();
  const groups = groupConversationsByDate(chat.conversations);
  const accountName = auth.profile?.name ?? auth.profile?.username ?? t("account.fallback");

  const [menuOpen, setMenuOpen] = useState(false);
  const footerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (footerRef.current && !footerRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const selectTab = (tab: SettingsTab) => {
    setMenuOpen(false);
    ui.openSettings(tab);
  };
  const logout = () => {
    setMenuOpen(false);
    permissions.reset();
    void auth.logout();
  };

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border/60 bg-sidebar">
      {/* Nouvelle conversation */}
      <div className="px-3 pb-1 pt-3">
        <button
          type="button"
          onClick={() => chat.newConversation()}
          className="group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          <span className="flex size-5 items-center justify-center rounded-md bg-clay text-clay-foreground shadow-sm">
            <Plus className="size-3.5" />
          </span>
          {t("newConversation")}
        </button>
      </div>

      {/* Liste des conversations, groupée par date */}
      <nav className="scrollbar-thin mt-1 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map((group) => (
          <div key={group.key} className="mb-2">
            <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
              {t(`groups.${group.key}`)}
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
                      aria-label={t("deleteConversation")}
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

      {/* Rangée compte : ouvre d'abord le menu compte (popover) */}
      <div ref={footerRef} className="relative mt-2 border-t border-border/60 p-2">
        {menuOpen && <AccountMenu onSelect={selectTab} onLogout={logout} />}
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className={cn(
            "flex w-full min-w-0 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-accent",
            menuOpen && "bg-accent",
          )}
          title={t("account.menuTitle")}
        >
          <Avatar label={accountName} variant="clay" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium text-foreground">{accountName}</span>
            <span className="truncate text-[11px] text-muted-foreground">{t("account.subtitle")}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </div>
    </aside>
  );
});
