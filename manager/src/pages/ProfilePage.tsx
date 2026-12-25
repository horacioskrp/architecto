import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MdLock, MdSecurity, MdShield } from "react-icons/md";

import { usePermissions } from "@/auth/permissions";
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
  const { t } = useTranslation("profile");
  const { enabled, authenticated, username, name, email, startAccountAction } = useAuth();
  const { roles, permissions } = usePermissions();
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);

  const canManageCredentials = enabled && authenticated;
  const permGroups = useMemo(() => groupPermissions(permissions), [permissions]);

  async function run(action: "UPDATE_PASSWORD" | "CONFIGURE_TOTP") {
    setBusy(true);
    try {
      await startAccountAction(action); // redirige vers Keycloak
    } catch {
      setBusy(false);
      notify(t("security.startError"), "error");
    }
  }

  const displayName =
    name || username || t(enabled ? "user.admin" : "user.devAdmin", { ns: "nav" });
  const realmLabel = enabled ? "architecto-manager" : t("realm.dev");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="flex flex-col gap-6">
          <Card title={t("info.title")}>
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
              <InfoRow label={t("info.username")} value={username} />
              <InfoRow label={t("info.name")} value={name} />
              <InfoRow label={t("info.email")} value={email} />
              <InfoRow label={t("info.realm")} value={realmLabel} />
            </div>
          </Card>

          <Card title={t("roles.title")}>
            <div className="flex flex-col gap-4">
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t("roles.rolesLabel")}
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
                  {t("roles.permissionsLabel", { count: permissions.length })}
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
                    {t("roles.noPermission")}
                  </span>
                )}
              </div>
            </div>
          </Card>
        </div>

        <Card title={t("security.title")}>
          {canManageCredentials ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <MdShield className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">{t("security.intro")}</p>
              </div>
              <Separator className="my-1" />
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{t("security.password")}</p>
                    <p className="text-xs text-muted-foreground">{t("security.passwordDesc")}</p>
                  </div>
                  <Button variant="secondary" disabled={busy} onClick={() => run("UPDATE_PASSWORD")}>
                    <MdLock />
                    {t("security.changePassword")}
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{t("security.twoFactor")}</p>
                    <p className="text-xs text-muted-foreground">{t("security.twoFactorDesc")}</p>
                  </div>
                  <Button variant="secondary" disabled={busy} onClick={() => run("CONFIGURE_TOTP")}>
                    <MdSecurity />
                    {t("security.configure")}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3">
              <MdShield className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{t("security.disabled")}</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
