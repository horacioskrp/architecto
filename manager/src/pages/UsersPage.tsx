import { useCallback, useEffect, useMemo, useState } from "react";
import { MdOutlineVisibility, MdPersonAddAlt, MdVerifiedUser } from "react-icons/md";

import { ApiError, assignRole, inviteUser, listRoles, listUsers, setUserEnabled } from "@/api/client";
import type { Role, User } from "@/api/types";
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

export function UsersPage() {
  const { notify } = useToast();
  const { can } = usePermissions();
  const canInvite = can("users:invite");
  const canUpdate = can("users:update");
  const canAssign = can("users:assign_role");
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

      {/* Filtres : rôle + statut. */}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Rôle" htmlFor="filter-role" className="w-56">
          <Select
            ariaLabel="Filtrer par rôle"
            value={roleFilter}
            onValueChange={setRoleFilter}
            className="w-full"
            options={[
              { value: ALL, label: "Tous les rôles" },
              ...availableRoles.map((r) => ({ value: r, label: r })),
            ]}
          />
        </Field>
        <Field label="Statut" htmlFor="filter-status" className="w-48">
          <Select
            ariaLabel="Filtrer par statut"
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as StatusFilter)}
            className="w-full"
            options={[
              { value: "all", label: "Tous les statuts" },
              { value: "active", label: "Actifs" },
              { value: "disabled", label: "Désactivés" },
            ]}
          />
        </Field>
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

      <DataTable
        title="Utilisateurs"
        columns={columns}
        rows={filteredUsers}
        getRowId={(u) => u.id}
        searchText={(u) => `${u.username} ${u.email ?? ""}`}
        error={loadError}
        emptyLabel="Aucun utilisateur."
        actions={(u) => (
          <div className="flex items-center justify-end gap-1">
            <IconButton
              label="Voir les détails"
              variant="secondary"
              icon={<MdOutlineVisibility />}
              onClick={() => setDetailTarget(u)}
            />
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
