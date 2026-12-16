import * as Avatar from "@radix-ui/react-avatar";
import {
  MdExpandMore,
  MdHistory,
  MdLogout,
  MdOutlineBusiness,
  MdOutlinePeople,
  MdOutlineVerifiedUser,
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
    items: [
      { to: "/orgs", label: "Organisations", icon: MdOutlineBusiness },
      { to: "/grants", label: "Accès", icon: MdOutlineVerifiedUser },
    ],
  },
  {
    label: "Gérer",
    items: [
      { to: "/users", label: "Utilisateurs", icon: MdOutlinePeople },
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
        <Avatar.Root className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-fg">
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
  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between bg-topbar pl-5 pr-4 text-white">
        <div className="flex items-center gap-2.5">
          <span className="grid size-7 place-items-center rounded bg-accent text-sm font-black text-white">A</span>
          <span className="text-sm font-bold tracking-[0.18em]">ARCHITECTO</span>
          <span className="ml-2 hidden rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/70 sm:inline">
            Console Manager
          </span>
        </div>
        <UserMenu />
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="sidebar-scroll flex w-60 shrink-0 flex-col overflow-y-auto bg-sidebar py-4 text-sidebar-fg">
          {SECTIONS.map((section) => (
            <div key={section.label} className="mb-5">
              <p className="px-5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
                {section.label}
              </p>
              {section.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 border-l-[3px] px-[18px] py-2 text-sm transition-colors",
                      isActive
                        ? "border-accent bg-sidebar-active font-semibold text-white"
                        : "border-transparent text-sidebar-fg/80 hover:bg-sidebar-hover hover:text-white",
                    )
                  }
                >
                  <Icon className="size-[18px]" />
                  {label}
                </NavLink>
              ))}
            </div>
          ))}
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto bg-page">
          <div className="mx-auto max-w-4xl px-8 py-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
