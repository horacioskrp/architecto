import { type ReactNode, useMemo, useState } from "react";
import { observer } from "mobx-react-lite";
import { KeyRound, Loader2, LogOut, Shield, ShieldCheck } from "lucide-react";

import type { AccountAction } from "@/stores/AuthStore";
import { useStores } from "@/stores/context";

/** Regroupe les permissions `ressource:action` par ressource (préfixe). */
function groupPermissions(perms: string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const p of [...perms].sort()) {
    const resource = p.includes(":") ? p.slice(0, p.indexOf(":")) : p;
    groups.set(resource, [...(groups.get(resource) ?? []), p]);
  }
  return [...groups.entries()];
}

export const ProfilePanel = observer(function ProfilePanel() {
  const { auth, permissions } = useStores();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const p = auth.profile;
  const displayName = p?.name || p?.username || (auth.enabled ? "Utilisateur" : "Utilisateur dev");
  const realmLabel = auth.enabled ? "architecto-corp" : "dev (auth désactivée)";
  const canManage = auth.enabled && auth.authenticated;

  const permGroups = useMemo(() => {
    if (permissions.permissions === "all" || permissions.permissions === null) return [];
    return groupPermissions([...permissions.permissions]);
  }, [permissions.permissions]);

  async function run(action: AccountAction) {
    setBusy(true);
    setError(null);
    try {
      await auth.startAccountAction(action);
    } catch {
      setError("Impossible de démarrer l'action. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Identité */}
      <div className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-clay text-base font-semibold text-clay-foreground">
          {displayName.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{displayName}</p>
          <p className="truncate text-sm text-muted-foreground">
            {p?.email || p?.username || "—"}
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        <Row label="Identifiant" value={p?.username} />
        <Row label="Nom" value={p?.name} />
        <Row label="Email" value={p?.email} />
        <Row label="Realm" value={realmLabel} />
      </dl>

      {/* Rôles & permissions */}
      <Section title={`Rôles${permissions.roles.length ? ` (${permissions.roles.length})` : ""}`}>
        <div className="flex flex-wrap gap-1.5">
          {permissions.roles.length > 0 ? (
            permissions.roles.map((r) => (
              <span
                key={r}
                className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs"
              >
                {r}
              </span>
            ))
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </div>
      </Section>

      {permGroups.length > 0 && (
        <Section title="Permissions">
          <div className="flex flex-col gap-2">
            {permGroups.map(([resource, keys]) => (
              <div key={resource} className="flex flex-wrap items-center gap-1.5">
                <span className="w-20 shrink-0 text-xs font-medium text-muted-foreground">
                  {resource}
                </span>
                {keys.map((k) => (
                  <span
                    key={k}
                    className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground"
                  >
                    {k.slice(k.indexOf(":") + 1)}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Sécurité */}
      <Section title="Sécurité">
        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {canManage ? (
          <div className="flex flex-col gap-3">
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <Shield className="mt-0.5 size-4 shrink-0" />
              La gestion des identifiants est assurée par Keycloak : une fenêtre
              s'ouvre le temps de l'opération.
            </p>
            <SecurityRow
              title="Mot de passe"
              hint="Modifier votre mot de passe de connexion."
              icon={<KeyRound className="size-4" />}
              label="Changer"
              busy={busy}
              onClick={() => void run("UPDATE_PASSWORD")}
            />
            <SecurityRow
              title="Double authentification (2FA)"
              hint="Configurer une application d'authentification (TOTP)."
              icon={<ShieldCheck className="size-4" />}
              label="Configurer"
              busy={busy}
              onClick={() => void run("CONFIGURE_TOTP")}
            />
          </div>
        ) : (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Shield className="mt-0.5 size-4 shrink-0" />
            La gestion du mot de passe et de la 2FA n'est disponible qu'avec
            l'authentification activée.
          </p>
        )}
      </Section>

      {canManage && (
        <Section title="Session">
          <button
            type="button"
            onClick={() => {
              permissions.reset();
              void auth.logout();
            }}
            className="flex items-center gap-2 self-start rounded-lg border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
          >
            <LogOut className="size-4" />
            Se déconnecter
          </button>
        </Section>
      )}
    </div>
  );
});

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-foreground">{value || "—"}</dd>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </div>
  );
}

function SecurityRow({
  title,
  hint,
  icon,
  label,
  busy,
  onClick,
}: {
  title: string;
  hint: string;
  icon: ReactNode;
  label: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={onClick}
        className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm transition-colors hover:bg-accent disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : icon}
        {label}
      </button>
    </div>
  );
}
