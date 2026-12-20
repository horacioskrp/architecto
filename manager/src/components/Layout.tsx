import * as Avatar from "@radix-ui/react-avatar";
import { useState } from "react";
import {
  MdChevronLeft,
  MdChevronRight,
  MdExpandMore,
  MdHistory,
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

function UserMenu() {
  const { enabled, authenticated, logout } = useAuth();
  const label = enabled && authenticated ? "Administrateur" : "Dev admin";

  return (
    <DropdownMenu>
      <DropdownTrigger className="flex items-center gap-2 rounded px-2 py-1 text-sm text-white/90 outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-accent">
        <Avatar.Root className="flex size-7 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white">
          <Avatar.Fallback>{label.slice(0, 1).toUpperCase()}</Avatar.Fallback>
        </Avatar.Root>
        <span className="hidden sm:inline">{label}</span>
        <MdExpandMore className="size-4 opacity-70" />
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
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between bg-topbar pl-5 pr-4 text-white">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold tracking-[0.18em]">ARCHITECTO</span>
          <span className="hidden rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/70 sm:inline">
            Console Manager
          </span>
        </div>
        <UserMenu />
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "sidebar-scroll flex shrink-0 flex-col overflow-y-auto bg-sidebar py-4 text-sidebar-fg transition-[width] duration-200",
            collapsed ? "w-16" : "w-64",
          )}
        >
          <nav className="flex-1">
            {SECTIONS.map((section) => (
              <div key={section.label} className="mb-5">
                {collapsed ? (
                  <div className="mx-3 mb-1.5 h-px bg-white/10" />
                ) : (
                  <p className="px-5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
                    {section.label}
                  </p>
                )}
                {section.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-2.5 border-l-[3px] py-2 text-sm transition-colors",
                        collapsed ? "justify-center px-0" : "px-[17px]",
                        isActive
                          ? "border-primary bg-sidebar-active font-semibold text-white"
                          : "border-transparent text-sidebar-fg/80 hover:bg-sidebar-hover hover:text-white",
                      )
                    }
                  >
                    <Icon className="size-[18px] shrink-0" />
                    {!collapsed && label}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? "Agrandir la barre" : "Réduire la barre"}
            aria-label={collapsed ? "Agrandir la barre latérale" : "Réduire la barre latérale"}
            className={cn(
              "mt-2 flex items-center gap-2.5 border-t border-white/10 py-2.5 text-sm text-sidebar-fg/70 transition-colors hover:bg-sidebar-hover hover:text-white",
              collapsed ? "justify-center px-0" : "px-5",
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

        <main className="min-w-0 flex-1 overflow-y-auto bg-page">
          <div className="px-8 py-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
