// Contexte de permissions effectives de l'utilisateur courant.
//
// Source autoritative : `GET /management/me` (rôles builtin résolus via le
// catalogue backend + claim du token). En dev (auth désactivée), le backend
// renvoie le set complet (dev-admin) → toute l'UI est visible, à parité avec
// l'enforcement. Résilience : si `/me` est indisponible, on n'enferme pas
// l'utilisateur (repli permissif) — l'enforcement backend reste la vraie barrière.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { me } from "@/api/client";

type PermState = Set<string> | "all" | null;

export interface PermissionsValue {
  ready: boolean;
  can: (perm: string) => boolean;
  // can au moins une des permissions (utile pour un menu qui ouvre plusieurs actions).
  canAny: (...perms: string[]) => boolean;
  permissions: string[];
  roles: string[];
}

const PermissionsContext = createContext<PermissionsValue | null>(null);

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const [perms, setPerms] = useState<PermState>(null);
  const [roles, setRoles] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    me()
      .then((m) => {
        if (cancelled) return;
        setPerms(new Set(m.permissions));
        setRoles(m.roles);
      })
      .catch(() => {
        if (!cancelled) setPerms("all"); // /me indisponible → repli permissif
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const can = (perm: string): boolean =>
    perms === "all" ? true : perms ? perms.has(perm) : false;
  const canAny = (...list: string[]): boolean => list.some((p) => can(p));

  const value: PermissionsValue = {
    ready: perms !== null,
    can,
    canAny,
    permissions: perms === "all" || perms === null ? [] : [...perms],
    roles,
  };

  if (perms === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Chargement des permissions…
      </div>
    );
  }

  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
}

export function usePermissions(): PermissionsValue {
  const ctx = useContext(PermissionsContext);
  if (!ctx) throw new Error("usePermissions doit être utilisé dans <PermissionsProvider>.");
  return ctx;
}
