import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  MdDarkMode,
  MdExpandMore,
  MdHistory,
  MdKeyboardDoubleArrowLeft,
  MdKeyboardDoubleArrowRight,
  MdLightMode,
  MdLogout,
  MdOutlineAccountCircle,
  MdOutlineAdminPanelSettings,
  MdOutlineBusiness,
  MdOutlineLightbulb,
  MdOutlineMenuBook,
  MdOutlinePeople,
  MdOutlineSpaceDashboard,
  MdOutlineSpeed,
  MdOutlineTune,
  MdOutlineVpnKey,
  MdSearch,
} from "react-icons/md";
import { NavLink, Outlet, useNavigate } from "react-router-dom";

import { usePermissions } from "@/auth/permissions";
import { useAuth } from "@/auth/useAuth";
import { LanguageToggle } from "@/components/LanguageToggle";
import {
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/radix/DropdownMenu";
import { useTheme } from "@/components/theme";
import { cn } from "@/lib/cn";

// `perm` : permission minimale pour voir l'entrée (gating par permission).
// `labelKey` : clé i18n (espace de noms « nav ») du libellé.
type NavItem = { to: string; labelKey: string; icon: typeof MdSearch; perm: string };

const SECTIONS: { labelKey: string; items: NavItem[] }[] = [
  {
    labelKey: "sections.pilotage",
    items: [
      { to: "/dashboard", labelKey: "items.dashboard", icon: MdOutlineSpaceDashboard, perm: "dashboard:view" },
      { to: "/usage", labelKey: "items.usage", icon: MdOutlineSpeed, perm: "usage:view" },
    ],
  },
  {
    labelKey: "sections.configurer",
    items: [
      { to: "/orgs", labelKey: "items.orgs", icon: MdOutlineBusiness, perm: "teams:view" },
      { to: "/models", labelKey: "items.models", icon: MdOutlineTune, perm: "models:view" },
    ],
  },
  {
    labelKey: "sections.gerer",
    items: [
      { to: "/users", labelKey: "items.users", icon: MdOutlinePeople, perm: "users:view" },
      {
        to: "/roles",
        labelKey: "items.roles",
        icon: MdOutlineAdminPanelSettings,
        perm: "roles:view",
      },
      {
        to: "/permissions",
        labelKey: "items.permissions",
        icon: MdOutlineVpnKey,
        perm: "roles:view",
      },
      { to: "/knowledge", labelKey: "items.knowledge", icon: MdOutlineMenuBook, perm: "knowledge:view" },
      { to: "/memory", labelKey: "items.memory", icon: MdOutlineLightbulb, perm: "memory:view" },
      { to: "/audit", labelKey: "items.audit", icon: MdHistory, perm: "audit:view" },
    ],
  },
];

function ThemeToggle({ className }: { className?: string }) {
  const { t } = useTranslation("common");
  const { resolved, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={resolved === "dark" ? t("theme.toLight") : t("theme.toDark")}
      title={resolved === "dark" ? t("theme.light") : t("theme.dark")}
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-md text-sidebar-foreground outline-none transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
    >
      {resolved === "dark" ? <MdLightMode className="size-5" /> : <MdDarkMode className="size-5" />}
    </button>
  );
}

export function Layout() {
  const { t } = useTranslation("nav");
  const { enabled, authenticated, logout, username, name } = useAuth();
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");

  const userLabel =
    name || username || (enabled && authenticated ? t("user.admin") : t("user.devAdmin"));

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SECTIONS.map((s) => ({
      ...s,
      // Gating par permission : on ne montre que les entrées autorisées,
      // puis on applique le filtre de recherche (sur le libellé traduit).
      items: s.items.filter(
        (i) => can(i.perm) && (!q || t(i.labelKey).toLowerCase().includes(q)),
      ),
    })).filter((s) => s.items.length > 0);
  }, [query, can, t]);

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside
        className={cn(
          "flex shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200",
          collapsed ? "w-16" : "w-64",
        )}
      >
        {/* Logo + repli */}
        <div className="flex h-14 shrink-0 items-center justify-between px-4">
          {!collapsed && (
            <span className="text-sm font-bold tracking-[0.18em] text-white">ARCHITECTO</span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
            className="grid size-8 shrink-0 place-items-center rounded-md text-sidebar-foreground outline-none transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-1 focus-visible:ring-ring"
          >
            {collapsed ? (
              <MdKeyboardDoubleArrowRight className="size-5" />
            ) : (
              <MdKeyboardDoubleArrowLeft className="size-5" />
            )}
          </button>
        </div>

        {/* Recherche */}
        {!collapsed && (
          <div className="px-3 pb-3">
            <div className="relative">
              <MdSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-sidebar-foreground/60" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("sidebar.searchPlaceholder")}
                aria-label={t("sidebar.searchAria")}
                className="h-9 w-full rounded-md border border-sidebar-border bg-white/5 py-1.5 pl-8 pr-3 text-sm text-white outline-none transition-colors placeholder:text-sidebar-foreground/60 focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
          </div>
        )}

        {/* Navigation */}
        <nav className="scroll-thin flex-1 overflow-y-auto px-3">
          {sections.map((section) => (
            <div key={section.labelKey} className="mb-5">
              {collapsed ? (
                <div className="mx-2 mb-2 h-px bg-sidebar-border" />
              ) : (
                <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                  {t(section.labelKey)}
                </p>
              )}
              <div className="space-y-1">
                {section.items.map(({ to, labelKey, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    title={collapsed ? t(labelKey) : undefined}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-3 rounded-md py-2 text-sm font-medium transition-colors",
                        collapsed ? "justify-center px-0" : "px-3",
                        isActive
                          ? "bg-brand text-brand-foreground"
                          : "text-sidebar-foreground hover:bg-white/5 hover:text-white",
                      )
                    }
                  >
                    <Icon className="size-[18px] shrink-0" />
                    {!collapsed && t(labelKey)}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Profil + thème */}
        <div className="shrink-0 border-t border-sidebar-border p-3">
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownTrigger
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-md py-1.5 text-left outline-none transition-colors hover:bg-white/5 focus-visible:ring-1 focus-visible:ring-ring",
                  collapsed ? "w-full justify-center px-0" : "flex-1 px-2",
                )}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-brand-foreground">
                  {userLabel.slice(0, 1).toUpperCase()}
                </span>
                {!collapsed && (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-white">{userLabel}</span>
                      <span className="block text-xs text-sidebar-foreground/60">{t("user.session")}</span>
                    </span>
                    <MdExpandMore className="size-4 shrink-0 text-sidebar-foreground/60" />
                  </>
                )}
              </DropdownTrigger>
              <DropdownContent side="top" align="start">
                <DropdownLabel>{t("user.session")}</DropdownLabel>
                <DropdownSeparator />
                <DropdownItem onSelect={() => navigate("/profile")}>
                  <MdOutlineAccountCircle className="size-4" />
                  {t("user.profile")}
                </DropdownItem>
                {enabled && authenticated ? (
                  <>
                    <DropdownSeparator />
                    <DropdownItem tone="danger" onSelect={logout}>
                      <MdLogout className="size-4" />
                      {t("user.logout")}
                    </DropdownItem>
                  </>
                ) : (
                  <DropdownItem>{t("user.authDisabled")}</DropdownItem>
                )}
              </DropdownContent>
            </DropdownMenu>
            {!collapsed && <LanguageToggle />}
            {!collapsed && <ThemeToggle />}
          </div>
        </div>
      </aside>

      <main className="scroll-thin min-w-0 flex-1 overflow-y-auto bg-background">
        <div className="w-full px-8 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
