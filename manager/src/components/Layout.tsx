import { useState } from "react";
import {
  MdChevronLeft,
  MdChevronRight,
  MdDarkMode,
  MdExpandMore,
  MdHistory,
  MdLightMode,
  MdLogout,
  MdOutlineAdminPanelSettings,
  MdOutlineBusiness,
  MdOutlineMenuBook,
  MdOutlinePeople,
} from "react-icons/md";
import { NavLink, Outlet } from "react-router-dom";

import { useAuth } from "@/auth/useAuth";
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

const SECTIONS = [
  {
    label: "Configurer",
    items: [{ to: "/orgs", label: "Teams", icon: MdOutlineBusiness }],
  },
  {
    label: "Gérer",
    items: [
      { to: "/users", label: "Utilisateurs", icon: MdOutlinePeople },
      { to: "/roles", label: "Rôles & permissions", icon: MdOutlineAdminPanelSettings },
      { to: "/knowledge", label: "Connaissances", icon: MdOutlineMenuBook },
      { to: "/audit", label: "Audit", icon: MdHistory },
    ],
  },
];

function ThemeToggle() {
  const { resolved, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={resolved === "dark" ? "Passer en clair" : "Passer en sombre"}
      title={resolved === "dark" ? "Thème clair" : "Thème sombre"}
      className="grid size-9 place-items-center rounded-md border border-input bg-background text-muted-foreground shadow-sm outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
    >
      {resolved === "dark" ? <MdLightMode className="size-5" /> : <MdDarkMode className="size-5" />}
    </button>
  );
}

function UserMenu() {
  const { enabled, authenticated, logout } = useAuth();
  const label = enabled && authenticated ? "Administrateur" : "Dev admin";

  return (
    <DropdownMenu>
      <DropdownTrigger className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring">
        <span className="grid size-7 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {label.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden text-foreground sm:inline">{label}</span>
        <MdExpandMore className="size-4 text-muted-foreground" />
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel>Session</DropdownLabel>
        {enabled && authenticated ? (
          <>
            <DropdownSeparator />
            <DropdownItem tone="danger" onSelect={logout}>
              <MdLogout className="size-4" />
              Se déconnecter
            </DropdownItem>
          </>
        ) : (
          <DropdownItem>Auth désactivée (dev)</DropdownItem>
        )}
      </DropdownContent>
    </DropdownMenu>
  );
}

export function Layout() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between border-b bg-background pl-5 pr-4">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold tracking-[0.18em] text-foreground">ARCHITECTO</span>
          <span className="hidden rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline">
            Console Manager
          </span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "scroll-thin flex shrink-0 flex-col overflow-y-auto border-r bg-sidebar py-4 text-sidebar-foreground transition-[width] duration-200",
            collapsed ? "w-16" : "w-64",
          )}
        >
          <nav className="flex-1 px-3">
            {SECTIONS.map((section) => (
              <div key={section.label} className="mb-6">
                {collapsed ? (
                  <div className="mx-2 mb-2 h-px bg-sidebar-border" />
                ) : (
                  <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {section.label}
                  </p>
                )}
                <div className="space-y-1">
                  {section.items.map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      title={collapsed ? label : undefined}
                      className={({ isActive }) =>
                        cn(
                          "flex items-center gap-3 rounded-md py-2 text-sm font-medium transition-colors",
                          collapsed ? "justify-center px-0" : "px-3",
                          isActive
                            ? "bg-primary/10 text-primary"
                            : "text-sidebar-foreground hover:bg-accent hover:text-foreground",
                        )
                      }
                    >
                      <Icon className="size-[18px] shrink-0" />
                      {!collapsed && label}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? "Agrandir la barre" : "Réduire la barre"}
            aria-label={collapsed ? "Agrandir la barre latérale" : "Réduire la barre latérale"}
            className={cn(
              "mx-3 mt-2 flex items-center gap-3 rounded-md border-t border-sidebar-border py-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground",
              collapsed ? "justify-center px-0" : "px-3",
            )}
          >
            {collapsed ? (
              <MdChevronRight className="size-5 shrink-0" />
            ) : (
              <>
                <MdChevronLeft className="size-5 shrink-0" />
                Réduire
              </>
            )}
          </button>
        </aside>

        <main className="scroll-thin min-w-0 flex-1 overflow-y-auto bg-background">
          <div className="mx-auto max-w-6xl px-8 py-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
