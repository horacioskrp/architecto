import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { BarChart3, FileText, Library, LogOut, Palette, Settings } from "lucide-react";

import { Avatar } from "@/components/layout/Brand";
import { useStores } from "@/stores/context";
import type { SettingsTab } from "@/stores/UiStore";

interface MenuItem {
  tab: SettingsTab;
  icon: typeof Settings;
  perm?: string;
}

const ITEMS: MenuItem[] = [
  { tab: "profile", icon: Settings },
  { tab: "appearance", icon: Palette },
  { tab: "usage", icon: BarChart3, perm: "app:use" },
  { tab: "knowledge", icon: Library, perm: "knowledge:read" },
  { tab: "decisions", icon: FileText, perm: "memory:read" },
];

/**
 * Menu compte (popover ancré au-dessus de la rangée compte). Chaque entrée ouvre
 * le modal Paramètres sur l'onglet correspondant ; la dernière déconnecte.
 */
export const AccountMenu = observer(function AccountMenu({
  onSelect,
  onLogout,
}: {
  onSelect: (tab: SettingsTab) => void;
  onLogout: () => void;
}) {
  const { t } = useTranslation("layout");
  const { auth, permissions } = useStores();
  const accountName = auth.profile?.name ?? auth.profile?.username ?? t("account.fallback");
  const accountSub =
    auth.profile?.email ?? (auth.enabled ? "architecto-corp" : t("profile.realmDev", { ns: "settings" }));
  const items = ITEMS.filter((i) => !i.perm || permissions.can(i.perm));
  const itemLabel = (tab: SettingsTab) =>
    tab === "profile" ? t("title", { ns: "settings" }) : t(`tabs.${tab}.label`, { ns: "settings" });

  return (
    <div
      role="menu"
      aria-label={t("account.menuAria")}
      className="absolute inset-x-2 bottom-full z-20 mb-1 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl"
    >
      {/* En-tête : identité */}
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <Avatar label={accountName} variant="clay" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{accountName}</p>
          <p className="truncate text-xs text-muted-foreground">{accountSub}</p>
        </div>
      </div>

      {/* Entrées → onglets du modal Paramètres */}
      <div className="p-1">
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <button
              key={it.tab}
              type="button"
              role="menuitem"
              onClick={() => onSelect(it.tab)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{itemLabel(it.tab)}</span>
            </button>
          );
        })}
      </div>

      {/* Déconnexion */}
      <div className="border-t border-border p-1">
        <button
          type="button"
          role="menuitem"
          onClick={onLogout}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
        >
          <LogOut className="size-4 shrink-0" />
          <span className="truncate">{t("logout", { ns: "settings" })}</span>
          {!auth.enabled && (
            <span className="ml-auto rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {t("devBadge", { ns: "settings" })}
            </span>
          )}
        </button>
      </div>
    </div>
  );
});
