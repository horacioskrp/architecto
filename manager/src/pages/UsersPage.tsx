import { useCallback, useEffect, useMemo, useState } from "react";
import { MdInsights, MdOutlineVisibility, MdPersonAddAlt, MdVerifiedUser } from "react-icons/md";

import {
  ApiError,
  assignRole,
  getUserUsage,
  inviteUser,
  listRoles,
  listUsers,
  setUserEnabled,
} from "@/api/client";
import type { Role, UsageBucket, User, UserUsage } from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { Column, DataTable } from "@/components/DataTable";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { Select } from "@/components/radix/Select";
import { Switch } from "@/components/radix/Switch";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";

const CORP_REALM = "architecto-corp";

type StatusFilter = "all" | "active" | "disabled";
const ALL = "__all__";

/** Formate une date ISO en date+heure courtes (fr-FR), ou « — » si absente/invalide. */
function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

/** Entier formaté avec séparateurs de milliers (fr-FR), ex. 12 345. */
function formatInt(n: number): string {
  return n.toLocaleString("fr-FR");
}

/** Jour ISO "YYYY-MM-DD" → libellé court (fr-FR), ex. « 23 déc. ». */
function formatDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
}

export function UsersPage() {
  const { notify } = useToast();
  const { can } = usePermissions();
  const canInvite = can("users:invite");
  const canUpdate = can("users:update");
  const canAssign = can("users:assign_role");
  const canView = can("users:view");
  const [users, setUsers] = useState<User[]>([]);
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toDisable, setToDisable] = useState<User | null>(null);
  // Attribution de rôle (realm corp) à un utilisateur.
  const [assignTarget, setAssignTarget] = useState<User | null>(null);
  const [corpRoles, setCorpRoles] = useState<Role[]>([]);
  const [roleName, setRoleName] = useState("");
  const [assignBusy, setAssignBusy] = useState(false);
  // Détails (action « Voir »).
  const [detailTarget, setDetailTarget] = useState<User | null>(null);
  // Filtres.
  const [roleFilter, setRoleFilter] = useState<string>(ALL);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // Consommation de tokens (drawer).
  const [usageTarget, setUsageTarget] = useState<User | null>(null);
  const [usage, setUsage] = useState<UserUsage | null>(null);
  const [usageBusy, setUsageBusy] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setUsers(await listUsers());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Rôles présents dans la liste (pour le filtre), triés.
  const availableRoles = useMemo(
    () => [...new Set(users.flatMap((u) => u.roles))].sort(),
    [users],
  );

  // Application des filtres rôle + statut (la recherche texte reste dans la DataTable).
  const filteredUsers = useMemo(
    () =>
      users.filter((u) => {
        if (roleFilter !== ALL && !u.roles.includes(roleFilter)) return false;
        if (statusFilter === "active" && !u.enabled) return false;
        if (statusFilter === "disabled" && u.enabled) return false;
        return true;
      }),
    [users, roleFilter, statusFilter],
  );

  async function invite(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!username.trim() || !email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await inviteUser(username.trim(), email.trim());
      notify(`Invitation envoyée à ${email.trim()}.`);
      setUsername("");
      setEmail("");
      setOpen(false);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Invitation impossible.";
      setError(msg);
      notify(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  const applyEnabled = useCallback(
    async (user: User, enabled: boolean) => {
      try {
        await setUserEnabled(user.id, enabled);
        notify(enabled ? `${user.username} activé.` : `${user.username} désactivé.`);
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : "Action impossible.", "error");
      }
    },
    [notify, refresh],
  );

  async function openAssign(user: User): Promise<void> {
    setRoleName("");
    setAssignTarget(user);
    try {
      const cat = await listRoles();
      const corp = cat.realms.find((r) => r.realm === CORP_REALM);
      setCorpRoles(corp?.roles ?? []);
    } catch {
      setCorpRoles([]);
    }
  }

  async function submitAssign(): Promise<void> {
    if (!assignTarget || !roleName) return;
    setAssignBusy(true);
    try {
      await assignRole(assignTarget.id, roleName);
      notify(`Rôle « ${roleName} » attribué à ${assignTarget.username}.`);
      setAssignTarget(null);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Attribution impossible.", "error");
    } finally {
      setAssignBusy(false);
    }
  }

  async function openUsage(user: User): Promise<void> {
    setUsageTarget(user);
    setUsage(null);
    setUsageError(null);
    setUsageBusy(true);
    try {
      setUsage(await getUserUsage(user.id));
    } catch (err) {
      setUsageError(err instanceof ApiError ? err.message : "Chargement impossible.");
    } finally {
      setUsageBusy(false);
    }
  }

  const columns: Column<User>[] = [
    {
      key: "user",
      header: "Utilisateur",
      render: (u) => (
        <div>
          <div className="font-medium text-foreground">{u.username}</div>
          {u.email && <div className="text-xs text-muted-foreground">{u.email}</div>}
        </div>
      ),
    },
    {
      key: "roles",
      header: "Rôle",
      render: (u) =>
        u.roles.length ? (
          <div className="flex flex-wrap gap-1">
            {u.roles.map((r) => (
              <Badge key={r} tone="slate">
                {r}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      key: "created",
      header: "Date de création",
      render: (u) => (
        <span className="text-sm tabular-nums text-muted-foreground">
          {formatDate(u.created_at)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Statut",
      render: (u) => (
        <div className="flex items-center gap-2">
          {canUpdate && (
            <Switch
              checked={u.enabled}
              onCheckedChange={(next) => {
                if (next) void applyEnabled(u, true);
                else setToDisable(u);
              }}
              ariaLabel={`Activer ${u.username}`}
            />
          )}
          {u.enabled ? <Badge tone="teal">Actif</Badge> : <Badge tone="red">Désactivé</Badge>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Utilisateurs"
        subtitle="Annuaire du realm corp (via l'Admin API Keycloak)."
        actions={
          canInvite ? (
            <Button
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              <MdPersonAddAlt className="size-4" />
              Inviter
            </Button>
          ) : undefined
        }
      />

      <DataTable
        title="Utilisateurs"
        columns={columns}
        rows={filteredUsers}
        getRowId={(u) => u.id}
        searchText={(u) => `${u.username} ${u.email ?? ""}`}
        error={loadError}
        emptyLabel="Aucun utilisateur."
        toolbar={
          <div className="flex items-center gap-2">
            <Select
              ariaLabel="Filtrer par rôle"
              value={roleFilter}
              onValueChange={setRoleFilter}
              className="h-9 w-44"
              options={[
                { value: ALL, label: "Tous les rôles" },
                ...availableRoles.map((r) => ({ value: r, label: r })),
              ]}
            />
            <Select
              ariaLabel="Filtrer par statut"
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as StatusFilter)}
              className="h-9 w-40"
              options={[
                { value: "all", label: "Tous les statuts" },
                { value: "active", label: "Actifs" },
                { value: "disabled", label: "Désactivés" },
              ]}
            />
            {(roleFilter !== ALL || statusFilter !== "all") && (
              <Button
                variant="ghost"
                onClick={() => {
                  setRoleFilter(ALL);
                  setStatusFilter("all");
                }}
              >
                Réinitialiser
              </Button>
            )}
          </div>
        }
        actions={(u) => (
          <div className="flex items-center justify-end gap-1">
            <IconButton
              label="Voir les détails"
              variant="secondary"
              icon={<MdOutlineVisibility />}
              onClick={() => setDetailTarget(u)}
            />
            {canView && (
              <IconButton
                label="Consommation de tokens"
                variant="secondary"
                icon={<MdInsights />}
                onClick={() => void openUsage(u)}
              />
            )}
            {canAssign && (
              <IconButton
                label="Assigner un rôle"
                variant="secondary"
                icon={<MdVerifiedUser />}
                onClick={() => void openAssign(u)}
              />
            )}
          </div>
        )}
      />

      <Drawer
        open={open}
        onOpenChange={setOpen}
        title="Inviter un utilisateur"
        description="Crée un compte dans le realm corp (Keycloak)."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="invite-form" disabled={busy}>
              {busy ? "Invitation…" : "Inviter"}
            </Button>
          </>
        }
      >
        <form id="invite-form" onSubmit={invite} className="space-y-4">
          <Field label="Nom d'utilisateur" htmlFor="u-name">
            <Input id="u-name" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="jdupont" />
          </Field>
          <Field label="E-mail" htmlFor="u-email">
            <Input
              id="u-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="j.dupont@acme.io"
            />
          </Field>
          <ErrorText message={error} />
        </form>
      </Drawer>

      <Drawer
        open={assignTarget !== null}
        onOpenChange={(o) => {
          if (!o) setAssignTarget(null);
        }}
        title={assignTarget ? `Assigner un rôle à ${assignTarget.username}` : ""}
        description="Attribue un rôle du realm corp (application) à cet utilisateur."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssignTarget(null)}>
              Annuler
            </Button>
            <Button disabled={!roleName || assignBusy} onClick={() => void submitAssign()}>
              {assignBusy ? "Attribution…" : "Assigner"}
            </Button>
          </>
        }
      >
        <Field label="Rôle" htmlFor="assign-role">
          <Select
            ariaLabel="Rôle"
            value={roleName}
            onValueChange={setRoleName}
            placeholder={corpRoles.length ? "Choisir un rôle…" : "Aucun rôle"}
            className="w-full"
            options={corpRoles.map((r) => ({
              value: r.name,
              label: r.description ? `${r.name} — ${r.description}` : r.name,
            }))}
          />
        </Field>
      </Drawer>

      <Drawer
        open={detailTarget !== null}
        onOpenChange={(o) => {
          if (!o) setDetailTarget(null);
        }}
        title={detailTarget ? detailTarget.username : ""}
        description="Détails de l'utilisateur (realm corp)."
        footer={
          <Button variant="ghost" onClick={() => setDetailTarget(null)}>
            Fermer
          </Button>
        }
      >
        {detailTarget && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-base font-semibold text-brand-foreground">
                {detailTarget.username.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate font-medium text-foreground">{detailTarget.username}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {detailTarget.email || "—"}
                </div>
              </div>
              {detailTarget.enabled ? (
                <Badge tone="teal">Actif</Badge>
              ) : (
                <Badge tone="red">Désactivé</Badge>
              )}
            </div>

            <div className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2.5">
              <span className="text-muted-foreground">Identifiant</span>
              <span className="break-all font-mono text-xs text-foreground">{detailTarget.id}</span>
              <span className="text-muted-foreground">E-mail</span>
              <span className="break-all text-foreground">{detailTarget.email || "—"}</span>
              <span className="text-muted-foreground">Créé le</span>
              <span className="tabular-nums text-foreground">{formatDate(detailTarget.created_at)}</span>
              <span className="text-muted-foreground">Rôles</span>
              <span className="flex flex-wrap gap-1">
                {detailTarget.roles.length ? (
                  detailTarget.roles.map((r) => (
                    <Badge key={r} tone="slate">
                      {r}
                    </Badge>
                  ))
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </span>
            </div>
          </div>
        )}
      </Drawer>

      <Drawer
        open={usageTarget !== null}
        onOpenChange={(o) => {
          if (!o) setUsageTarget(null);
        }}
        title={usageTarget ? `Consommation — ${usageTarget.username}` : ""}
        description="Tokens LLM consommés par cet utilisateur (agent Architecto)."
        footer={
          <Button variant="ghost" onClick={() => setUsageTarget(null)}>
            Fermer
          </Button>
        }
      >
        {usageBusy && <div className="text-sm text-muted-foreground">Chargement…</div>}
        <ErrorText message={usageError} />
        {!usageBusy && !usageError && usage && <UsageReport usage={usage} />}
      </Drawer>

      <ConfirmDialog
        open={toDisable !== null}
        onOpenChange={(o) => {
          if (!o) setToDisable(null);
        }}
        title="Désactiver l'utilisateur ?"
        description={
          toDisable ? `${toDisable.username} ne pourra plus se connecter tant qu'il n'est pas réactivé.` : ""
        }
        confirmLabel="Désactiver"
        destructive
        onConfirm={() => {
          if (toDisable) void applyEnabled(toDisable, false);
          setToDisable(null);
        }}
      />
    </div>
  );
}

/** Carte d'une métrique (valeur + libellé). */
function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5">
      <div className="text-lg font-semibold tabular-nums text-foreground">{formatInt(value)}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

/** Détail de consommation : totaux, histogramme par jour, tableau par modèle. */
function UsageReport({ usage }: { usage: UserUsage }) {
  if (usage.calls === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Aucune consommation enregistrée pour cet utilisateur.
      </p>
    );
  }

  const maxDay = Math.max(1, ...usage.by_day.map((d) => d.total_tokens));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Tokens au total" value={usage.total_tokens} />
        <Stat label="Appels au modèle" value={usage.calls} />
        <Stat label="Tokens d'entrée (prompt)" value={usage.prompt_tokens} />
        <Stat label="Tokens de sortie (réponse)" value={usage.completion_tokens} />
      </div>

      <section className="space-y-2.5">
        <h3 className="text-sm font-semibold text-foreground">Par jour</h3>
        <div className="space-y-1.5">
          {usage.by_day.map((d) => (
            <div key={d.key} className="flex items-center gap-2">
              <span className="w-16 shrink-0 text-xs tabular-nums text-muted-foreground">
                {formatDay(d.key)}
              </span>
              <div className="h-5 flex-1 overflow-hidden rounded bg-muted">
                <div
                  className="h-full rounded bg-brand"
                  style={{ width: `${Math.max(2, (d.total_tokens / maxDay) * 100)}%` }}
                />
              </div>
              <span className="w-16 shrink-0 text-right text-xs tabular-nums text-foreground">
                {formatInt(d.total_tokens)}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2.5">
        <h3 className="text-sm font-semibold text-foreground">Par modèle</h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-1.5 font-medium">Modèle</th>
              <th className="py-1.5 text-right font-medium">Appels</th>
              <th className="py-1.5 text-right font-medium">Tokens</th>
            </tr>
          </thead>
          <tbody>
            {usage.by_model.map((m: UsageBucket) => (
              <tr key={m.key} className="border-b last:border-0">
                <td className="py-1.5 font-mono text-xs text-foreground">{m.key}</td>
                <td className="py-1.5 text-right tabular-nums text-muted-foreground">
                  {formatInt(m.calls)}
                </td>
                <td className="py-1.5 text-right tabular-nums text-foreground">
                  {formatInt(m.total_tokens)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
