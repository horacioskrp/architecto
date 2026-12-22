import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MdAdd,
  MdClose,
  MdDeleteOutline,
  MdEdit,
  MdMoreVert,
  MdPersonAddAlt,
  MdToggleOff,
  MdToggleOn,
  MdTune,
} from "react-icons/md";

import {
  ApiError,
  createOrg,
  deleteOrg,
  grantAccess,
  listGrants,
  listOrgs,
  listUsers,
  revokeGrant,
  updateOrg,
} from "@/api/client";
import type { Grant, Org, User } from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { Column, DataTable } from "@/components/DataTable";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import {
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/radix/DropdownMenu";
import { Drawer } from "@/components/radix/Drawer";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";
import { slugify } from "@/lib/slug";

// Rôles proposés (le backend accepte toute chaîne ; ceux-ci couvrent les cas usuels).
const ROLE_OPTIONS = [
  { value: "member", label: "Membre" },
  { value: "project-owner", label: "Propriétaire de projet" },
  { value: "manager", label: "Manager" },
  { value: "auditor", label: "Auditeur" },
];

export function OrgsPage() {
  const { notify } = useToast();
  const { can } = usePermissions();
  const canCreate = can("teams:create");
  const canUpdate = can("teams:update");
  const canDelete = can("teams:delete");
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [usersById, setUsersById] = useState<Map<string, User>>(new Map());
  const [directoryUsers, setDirectoryUsers] = useState<User[]>([]);
  const [membersByOrg, setMembersByOrg] = useState<Record<string, Grant[]>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  // Tiroir de création
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const slug = useMemo(() => slugify(name), [name]);

  // Tiroir d'édition
  const [editing, setEditing] = useState<Org | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Tiroir de gestion des membres
  const [managed, setManaged] = useState<Org | null>(null);
  const [attachSub, setAttachSub] = useState("");
  const [attachRole, setAttachRole] = useState("member");
  const [attaching, setAttaching] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  // Suppression
  const [toDelete, setToDelete] = useState<Org | null>(null);

  const userLabel = useCallback(
    (sub: string) => usersById.get(sub)?.username ?? sub,
    [usersById],
  );

  const loadMembers = useCallback(async (slugs: string[]) => {
    const entries = await Promise.all(
      slugs.map(async (s) => [s, await listGrants(s).catch(() => [])] as const),
    );
    setMembersByOrg(Object.fromEntries(entries));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const loaded = await listOrgs();
      setOrgs(loaded);
      setLoadError(null);
      await loadMembers(loaded.map((o) => o.slug));
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
    // Annuaire Keycloak : optionnel (indisponible en dev sans Keycloak).
    try {
      const users = await listUsers();
      setDirectoryUsers(users);
      setUsersById(new Map(users.map((u) => [u.id, u])));
    } catch {
      setDirectoryUsers([]);
    }
  }, [loadMembers]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // --- création ---------------------------------------------------------------

  function openCreate(): void {
    setName("");
    setDescription("");
    setCreateError(null);
    setCreateOpen(true);
  }

  async function submitCreate(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!name.trim() || !slug) return;
    setCreating(true);
    setCreateError(null);
    try {
      await createOrg(slug, name.trim(), description.trim() || null);
      notify(`Team « ${name.trim()} » créée.`);
      setCreateOpen(false);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Création impossible.";
      setCreateError(msg);
      notify(msg, "error");
    } finally {
      setCreating(false);
    }
  }

  // --- édition ----------------------------------------------------------------

  function openEdit(org: Org): void {
    setEditing(org);
    setEditName(org.name);
    setEditDesc(org.description ?? "");
    setEditError(null);
  }

  async function submitEdit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!editing || !editName.trim()) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateOrg(editing.slug, { name: editName.trim(), description: editDesc.trim() || null });
      notify("Team mise à jour.");
      setEditing(null);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Mise à jour impossible.";
      setEditError(msg);
      notify(msg, "error");
    } finally {
      setSavingEdit(false);
    }
  }

  // --- activation / suppression -----------------------------------------------

  const setEnabled = useCallback(
    async (org: Org, enabled: boolean) => {
      try {
        await updateOrg(org.slug, { enabled });
        notify(enabled ? `Team « ${org.name} » réactivée.` : `Team « ${org.name} » désactivée.`);
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : "Action impossible.", "error");
      }
    },
    [notify, refresh],
  );

  async function confirmDelete(): Promise<void> {
    if (!toDelete) return;
    const slugToDelete = toDelete.slug;
    try {
      await deleteOrg(slugToDelete);
      notify(`Team « ${toDelete.name} » supprimée.`);
      setToDelete(null);
      await refresh();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Suppression impossible.", "error");
    }
  }

  // --- gestion des membres ----------------------------------------------------

  const openManage = useCallback((org: Org) => {
    setManaged(org);
    setAttachSub("");
    setAttachRole("member");
    setManageError(null);
  }, []);

  const members = managed ? (membersByOrg[managed.slug] ?? []) : [];
  const memberSubs = new Set(members.map((g) => g.subject_sub));
  const attachableUsers = directoryUsers.filter((u) => !memberSubs.has(u.id));

  async function reloadManagedMembers(): Promise<void> {
    if (!managed) return;
    const grants = await listGrants(managed.slug).catch(() => []);
    setMembersByOrg((cur) => ({ ...cur, [managed.slug]: grants }));
  }

  async function attach(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!managed || !attachSub.trim()) return;
    setAttaching(true);
    setManageError(null);
    try {
      await grantAccess(managed.slug, attachSub.trim(), attachRole);
      notify("Utilisateur rattaché.");
      setAttachSub("");
      await reloadManagedMembers();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Rattachement impossible.";
      setManageError(msg);
      notify(msg, "error");
    } finally {
      setAttaching(false);
    }
  }

  async function changeRole(grant: Grant, role: string): Promise<void> {
    if (!managed || role === grant.role) return;
    try {
      await grantAccess(managed.slug, grant.subject_sub, role);
      notify("Rôle mis à jour.");
      await reloadManagedMembers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Action impossible.", "error");
    }
  }

  async function detach(grant: Grant): Promise<void> {
    try {
      await revokeGrant(grant.id);
      notify("Utilisateur détaché.");
      await reloadManagedMembers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Détachement impossible.", "error");
    }
  }

  const columns: Column<Org>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Nom",
        render: (o) => (
          <div>
            <div className="font-medium text-foreground">{o.name}</div>
            <div className="font-mono text-[11px] text-muted-foreground">{o.slug}</div>
          </div>
        ),
      },
      {
        key: "status",
        header: "Statut",
        render: (o) =>
          o.enabled ? <Badge tone="teal">Activée</Badge> : <Badge tone="red">Désactivée</Badge>,
      },
      {
        key: "description",
        header: "Description",
        render: (o) => <span className="text-muted-foreground">{o.description || "—"}</span>,
      },
      {
        key: "members",
        header: "Membres rattachés",
        render: (o) => {
          const grants = membersByOrg[o.slug] ?? [];
          if (grants.length === 0) return <span className="text-muted-foreground">—</span>;
          const names = grants.slice(0, 3).map((g) => userLabel(g.subject_sub));
          return (
            <div className="flex items-center gap-2">
              <Badge tone="teal">{grants.length}</Badge>
              <span className="truncate text-xs text-muted-foreground">
                {names.join(", ")}
                {grants.length > names.length ? ` +${grants.length - names.length}` : ""}
              </span>
            </div>
          );
        },
      },
    ],
    [membersByOrg, userLabel],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teams"
        subtitle="Teams isolées de la plateforme : rattachez les utilisateurs et gérez chaque team."
        actions={
          canCreate ? (
            <Button onClick={openCreate}>
              <MdAdd className="size-4" />
              Créer
            </Button>
          ) : undefined
        }
      />

      <DataTable
        title="Teams"
        columns={columns}
        rows={orgs}
        getRowId={(o) => o.id}
        searchText={(o) => `${o.slug} ${o.name} ${o.description ?? ""}`}
        emptyLabel="Aucune team."
        error={loadError}
        actions={(o) => (
          <div className="flex items-center justify-end gap-1">
            <IconButton label="Gérer la team" variant="secondary" icon={<MdTune />} onClick={() => openManage(o)} />
            {(canUpdate || canDelete) && (
              <DropdownMenu>
                <DropdownTrigger
                  aria-label={`Actions pour ${o.name}`}
                  className="grid size-8 place-items-center rounded-md border border-input bg-background text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <MdMoreVert className="size-5" />
                </DropdownTrigger>
                <DropdownContent>
                  {canUpdate && (
                    <DropdownItem onSelect={() => openEdit(o)}>
                      <MdEdit className="size-4" />
                      Éditer
                    </DropdownItem>
                  )}
                  {canUpdate && <DropdownSeparator />}
                  {canUpdate && o.enabled && (
                    <DropdownItem onSelect={() => void setEnabled(o, false)}>
                      <MdToggleOff className="size-4" />
                      Désactiver
                    </DropdownItem>
                  )}
                  {canUpdate && !o.enabled && (
                    <DropdownItem onSelect={() => void setEnabled(o, true)}>
                      <MdToggleOn className="size-4" />
                      Réactiver
                    </DropdownItem>
                  )}
                  {canDelete && !o.enabled && (
                    <DropdownItem tone="danger" onSelect={() => setToDelete(o)}>
                      <MdDeleteOutline className="size-4" />
                      Supprimer
                    </DropdownItem>
                  )}
                </DropdownContent>
              </DropdownMenu>
            )}
          </div>
        )}
      />

      {/* Création */}
      <Drawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Nouvelle team"
        description="Crée un tenant isolé de la plateforme."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="team-create-form" disabled={creating || !slug}>
              {creating ? "Création…" : "Créer la team"}
            </Button>
          </>
        }
      >
        <form id="team-create-form" onSubmit={submitCreate} className="space-y-4">
          <Field label="Nom" htmlFor="org-name">
            <Input
              id="org-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ACME Corp"
              autoFocus
            />
          </Field>
          <Field label="Description" htmlFor="org-desc">
            <textarea
              id="org-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Rôle de cette team (optionnel)…"
              rows={3}
              className="w-full resize-y rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-ring focus:ring-1 focus:ring-ring"
            />
          </Field>
          <div className="rounded border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
            Slug généré : <span className="font-mono text-foreground">{slug || "—"}</span>
          </div>
          <ErrorText message={createError} />
        </form>
      </Drawer>

      {/* Édition */}
      <Drawer
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
        title={editing ? `Éditer « ${editing.name} »` : ""}
        description={editing ? editing.slug : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Annuler
            </Button>
            <Button type="submit" form="team-edit-form" disabled={savingEdit || !editName.trim()}>
              {savingEdit ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </>
        }
      >
        <form id="team-edit-form" onSubmit={submitEdit} className="space-y-4">
          <Field label="Nom" htmlFor="edit-name">
            <Input id="edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
          </Field>
          <Field label="Description" htmlFor="edit-desc">
            <textarea
              id="edit-desc"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              rows={3}
              className="w-full resize-y rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-ring focus:ring-1 focus:ring-ring"
            />
          </Field>
          <ErrorText message={editError} />
        </form>
      </Drawer>

      {/* Gestion des membres */}
      <Drawer
        open={managed !== null}
        onOpenChange={(o) => {
          if (!o) setManaged(null);
        }}
        title={managed ? `Membres de « ${managed.name} »` : ""}
        description={managed ? managed.slug : undefined}
      >
        {managed && (
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Membres rattachés ({members.length})
            </h3>

            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun utilisateur rattaché.</p>
            ) : (
              <ul className="divide-y divide-border/70 rounded border border-border">
                {members.map((g) => {
                  const u = usersById.get(g.subject_sub);
                  const roleOptions = ROLE_OPTIONS.some((r) => r.value === g.role)
                    ? ROLE_OPTIONS
                    : [...ROLE_OPTIONS, { value: g.role, label: g.role }];
                  return (
                    <li key={g.id} className="flex items-center gap-2 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-foreground">
                          {u?.username ?? g.subject_sub}
                        </div>
                        {u?.email && <div className="truncate text-xs text-muted-foreground">{u.email}</div>}
                      </div>
                      <Select
                        ariaLabel={`Rôle de ${u?.username ?? g.subject_sub}`}
                        value={g.role}
                        onValueChange={(role) => void changeRole(g, role)}
                        options={roleOptions}
                        className="min-w-0 w-40 shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => void detach(g)}
                        title="Détacher"
                        aria-label={`Détacher ${u?.username ?? g.subject_sub}`}
                        className="grid size-8 shrink-0 place-items-center rounded text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <MdClose className="size-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Rattacher */}
            <form onSubmit={attach} className="space-y-2 rounded border border-border bg-muted p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <MdPersonAddAlt className="size-4" />
                Rattacher un utilisateur
              </p>
              {attachableUsers.length > 0 ? (
                <Select
                  ariaLabel="Utilisateur à rattacher"
                  value={attachSub}
                  onValueChange={setAttachSub}
                  placeholder="Choisir un utilisateur…"
                  options={attachableUsers.map((u) => ({
                    value: u.id,
                    label: u.email ? `${u.username} (${u.email})` : u.username,
                  }))}
                  className="w-full min-w-0"
                />
              ) : (
                <Input
                  value={attachSub}
                  onChange={(e) => setAttachSub(e.target.value)}
                  placeholder="sub Keycloak (uuid)…"
                />
              )}
              <div className="flex items-center gap-2">
                <Select
                  ariaLabel="Rôle"
                  value={attachRole}
                  onValueChange={setAttachRole}
                  options={ROLE_OPTIONS}
                  className="min-w-0 w-44"
                />
                <Button type="submit" disabled={attaching || !attachSub.trim()} className="ml-auto">
                  {attaching ? "Ajout…" : "Rattacher"}
                </Button>
              </div>
            </form>
            <ErrorText message={manageError} />
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
        title="Supprimer la team ?"
        description={
          toDelete
            ? `« ${toDelete.name} » et ses rattachements seront supprimés définitivement. Les documents déjà ingérés sous cette team ne seront plus rattachés à aucune team.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
