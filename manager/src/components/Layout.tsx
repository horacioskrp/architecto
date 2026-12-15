import { Building2, FileClock, LogOut, ShieldCheck, Users } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";

import { useAuth } from "@/auth/useAuth";
import { cn } from "@/lib/cn";

const NAV = [
  { to: "/orgs", label: "Organisations", icon: Building2 },
  { to: "/grants", label: "Accès", icon: ShieldCheck },
  { to: "/users", label: "Utilisateurs", icon: Users },
  { to: "/audit", label: "Audit", icon: FileClock },
];

export function Layout() {
  const { enabled, authenticated, logout } = useAuth();

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="px-5 py-4">
          <p className="text-sm font-semibold text-slate-900">Architecto</p>
          <p className="text-xs text-slate-500">Console Manager</p>
        </div>
        <nav className="flex-1 px-2">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  "mb-0.5 flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                  isActive
                    ? "bg-brand-muted font-medium text-brand"
                    : "text-slate-600 hover:bg-slate-100",
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        {enabled && authenticated && (
          <div className="border-t border-slate-100 p-2">
            <button
              type="button"
              onClick={logout}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 transition-colors hover:bg-slate-100"
            >
              <LogOut className="size-4" />
              Se déconnecter
            </button>
          </div>
        )}
      </aside>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-6 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
