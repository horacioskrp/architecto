import { useEffect, useMemo, useState } from "react";
import { MdLock, MdSecurity, MdShield } from "react-icons/md";

import { usePermissions } from "@/auth/permissions";
import { takeActionStatus } from "@/auth/service";
import { useAuth } from "@/auth/useAuth";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, Card, PageHeader, Separator } from "@/components/ui";

/** Ligne d'information (libellé + valeur), valeur « — » si absente. */
function InfoRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-4">
      <span className="w-40 shrink-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="min-w-0 break-words text-sm text-foreground">{value || "—"}</span>
    </div>
  );
}

/** Regroupe les permissions `ressource:action` par ressource (préfixe). */
function groupPermissions(perms: string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const p of [...perms].sort()) {
    const resource = p.includes(":") ? p.slice(0, p.indexOf(":")) : p;
    groups.set(resource, [...(groups.get(resource) ?? []), p]);
  }
  return [...groups.entries()];
}

export function ProfilePage() {
  const { enabled, authenticated, username, name, email, startAccountAction } = useAuth();
  const { roles, permissions } = usePermissions();
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);

  const canManageCredentials = enabled && authenticated;
  const permGroups = useMemo(() => groupPermissions(permissions), [permissions]);

  // Toast au retour d'une Application Initiated Action Keycloak.
  useEffect(() => {
    const result = takeActionStatus();
    if (!result) return;
    const label =
      result.action === "UPDATE_PASSWORD"
        ? "Mot de passe"
        : result.action === "CONFIGURE_TOTP"
          ? "Double authentification"
          : "Action";
    if (result.status === "success") notify(`${label} mis à jour.`, "success");
    else if (result.status === "cancelled") notify(`${label} : action annulée.`, "error");
    else notify(`${label} : l'action a échoué.`, "error");
  }, [notify]);

  async function run(action: "UPDATE_PASSWORD" | "CONFIGURE_TOTP") {
    setBusy(true);
    try {
      await startAccountAction(action); // redirige vers Keycloak
    } catch {
      setBusy(false);
      notify("Impossible de démarrer l'action.", "error");
    }
  }

  const displayName = name || username || (enabled ? "Administrateur" : "Dev admin");
  const realmLabel = enabled ? "architecto-manager" : "dev (auth désactivée)";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Mon profil"
        subtitle="Vos informations de compte, rôles et sécurité."
      />

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="flex flex-col gap-6">
          <Card title="Informations">
            <div className="flex items-center gap-4 pb-4">
              <span className="grid size-14 shrink-0 place-items-center rounded-full bg-brand text-lg font-semibold text-brand-foreground">
                {displayName.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-foreground">{displayName}</p>
                <p className="truncate text-sm text-muted-foreground">{email || username || "—"}</p>
              </div>
            </div>
            <Separator className="my-0" />
            <div className="flex flex-col gap-3 pt-4">
              <InfoRow label="Identifiant" value={username} />
              <InfoRow label="Nom" value={name} />
              <InfoRow label="Email" value={email} />
              <InfoRow label="Realm" value={realmLabel} />
            </div>
          </Card>

          <Card title="Rôles & permissions">
            <div className="flex flex-col gap-4">
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Rôles
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {roles.length > 0 ? (
                    roles.map((r) => (
                      <Badge key={r} tone="teal">
                        {r}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                  )}
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Permissions effectives ({permissions.length})
                </p>
                {permGroups.length > 0 ? (
                  <div className="flex flex-col gap-2.5">
                    {permGroups.map(([resource, keys]) => (
                      <div key={resource} className="flex flex-wrap items-center gap-1.5">
                        <span className="w-24 shrink-0 text-xs font-medium text-muted-foreground">
                          {resource}
                        </span>
                        {keys.map((k) => (
                          <Badge key={k}>{k.slice(k.indexOf(":") + 1)}</Badge>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    Aucune permission chargée.
                  </span>
                )}
              </div>
            </div>
          </Card>
        </div>

        <Card title="Sécurité">
          {canManageCredentials ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <MdShield className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  La gestion des identifiants est assurée par Keycloak. Vous serez redirigé
                  le temps de l'opération, puis ramené ici.
                </p>
              </div>
              <Separator className="my-1" />
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">Mot de passe</p>
                    <p className="text-xs text-muted-foreground">
                      Modifier votre mot de passe de connexion.
                    </p>
                  </div>
                  <Button variant="secondary" disabled={busy} onClick={() => run("UPDATE_PASSWORD")}>
                    <MdLock />
                    Changer
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                      Double authentification (2FA)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Configurer une application d'authentification (TOTP).
                    </p>
                  </div>
                  <Button variant="secondary" disabled={busy} onClick={() => run("CONFIGURE_TOTP")}>
                    <MdSecurity />
                    Configurer
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3">
              <MdShield className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                La gestion du mot de passe et de la 2FA n'est disponible qu'avec
                l'authentification activée (hors mode développement).
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
