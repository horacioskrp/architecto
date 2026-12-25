import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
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

// Valeurs de rôles proposées (le backend accepte toute chaîne ; libellés traduits).
const ROLE_VALUES = ["member", "project-owner", "manager", "auditor"] as const;
const ROLE_LABEL_KEYS: Record<string, string> = {
  member: "roleOptions.member",
  "project-owner": "roleOptions.projectOwner",
  manager: "roleOptions.manager",
  auditor: "roleOptions.auditor",
};

export function OrgsPage() {
  const { t } = useTranslation("orgs");
  const { notify } = useToast();
  const { can } = usePermissions();
  const ROLE_OPTIONS = useMemo(
    () => ROLE_VALUES.map((value) => ({ value, label: t(ROLE_LABEL_KEYS[value]) })),
    [t],
  );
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
      setLoadError(err instanceof ApiError ? err.message : t("errors.load"));
    }
    // Annuaire Keycloak : optionnel (indisponible en dev sans Keycloak).
    try {
      const users = await listUsers();
      setDirectoryUsers(users);
      setUsersById(new Map(users.map((u) => [u.id, u])));
    } catch {
      setDirectoryUsers([]);
    }
  }, [loadMembers, t]);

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
      notify(t("toast.created", { name: name.trim() }));
      setCreateOpen(false);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("errors.create");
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
      notify(t("toast.updated"));
      setEditing(null);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("errors.update");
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
        notify(enabled ? t("toast.enabled", { name: org.name }) : t("toast.disabled", { name: org.name }));
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : t("errors.action"), "error");
      }
    },
    [notify, refresh, t],
  );

  async function confirmDelete(): Promise<void> {
    if (!toDelete) return;
    const slugToDelete = toDelete.slug;
    try {
      await deleteOrg(slugToDelete);
      notify(t("toast.deleted", { name: toDelete.name }));
      setToDelete(null);
      await refresh();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : t("errors.delete"), "error");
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
      notify(t("toast.attached"));
      setAttachSub("");
      await reloadManagedMembers();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("errors.attach");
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
      notify(t("toast.roleUpdated"));
      await reloadManagedMembers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : t("errors.action"), "error");
    }
  }

  async function detach(grant: Grant): Promise<void> {
    try {
      await revokeGrant(grant.id);
      notify(t("toast.detached"));
      await reloadManagedMembers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : t("errors.detach"), "error");
    }
  }

  const columns: Column<Org>[] = useMemo(
    () => [
      {
        key: "name",
        header: t("columns.name"),
        render: (o) => (
          <div>
            <div className="font-medium text-foreground">{o.name}</div>
            <div className="font-mono text-[11px] text-muted-foreground">{o.slug}</div>
          </div>
        ),
      },
      {
        key: "status",
        header: t("columns.status"),
        render: (o) =>
          o.enabled ? <Badge tone="teal">{t("status.enabled")}</Badge> : <Badge tone="red">{t("status.disabled")}</Badge>,
      },
      {
        key: "description",
        header: t("columns.description"),
        render: (o) => <span className="text-muted-foreground">{o.description || "—"}</span>,
      },
      {
        key: "members",
        header: t("columns.members"),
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
    [membersByOrg, userLabel, t],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          canCreate ? (
            <Button onClick={openCreate}>
              <MdAdd className="size-4" />
              {t("create.button")}
            </Button>
          ) : undefined
        }
      />

      <DataTable
        title={t("title")}
        columns={columns}
        rows={orgs}
        getRowId={(o) => o.id}
        searchText={(o) => `${o.slug} ${o.name} ${o.description ?? ""}`}
        emptyLabel={t("table.empty")}
        error={loadError}
        actions={(o) => (
          <div className="flex items-center justify-end gap-1">
            <IconButton label={t("actions.manage")} variant="secondary" icon={<MdTune />} onClick={() => openManage(o)} />
            {(canUpdate || canDelete) && (
              <DropdownMenu>
                <DropdownTrigger
                  aria-label={t("actions.rowActions", { name: o.name })}
                  className="grid size-8 place-items-center rounded-md border border-input bg-background text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <MdMoreVert className="size-5" />
                </DropdownTrigger>
                <DropdownContent>
                  {canUpdate && (
                    <DropdownItem onSelect={() => openEdit(o)}>
                      <MdEdit className="size-4" />
                      {t("actions.edit")}
                    </DropdownItem>
                  )}
                  {canUpdate && <DropdownSeparator />}
                  {canUpdate && o.enabled && (
                    <DropdownItem onSelect={() => void setEnabled(o, false)}>
                      <MdToggleOff className="size-4" />
                      {t("actions.disable")}
                    </DropdownItem>
                  )}
                  {canUpdate && !o.enabled && (
                    <DropdownItem onSelect={() => void setEnabled(o, true)}>
                      <MdToggleOn className="size-4" />
                      {t("actions.enable")}
                    </DropdownItem>
                  )}
                  {canDelete && !o.enabled && (
                    <DropdownItem tone="danger" onSelect={() => setToDelete(o)}>
                      <MdDeleteOutline className="size-4" />
                      {t("actions.delete")}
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
        title={t("create.title")}
        description={t("create.subtitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="team-create-form" disabled={creating || !slug}>
              {creating ? t("create.submitting") : t("create.submit")}
            </Button>
          </>
        }
      >
        <form id="team-create-form" onSubmit={submitCreate} className="space-y-4">
          <Field label={t("fields.name")} htmlFor="org-name">
            <Input
              id="org-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("create.namePlaceholder")}
              autoFocus
            />
          </Field>
          <Field label={t("fields.description")} htmlFor="org-desc">
            <textarea
              id="org-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("create.descPlaceholder")}
              rows={3}
              className="w-full resize-y rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-ring focus:ring-1 focus:ring-ring"
            />
          </Field>
          <div className="rounded border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
            {t("create.slugGenerated")} <span className="font-mono text-foreground">{slug || "—"}</span>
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
        title={editing ? t("edit.title", { name: editing.name }) : ""}
        description={editing ? editing.slug : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="team-edit-form" disabled={savingEdit || !editName.trim()}>
              {savingEdit ? t("actions.saving", { ns: "common" }) : t("actions.save", { ns: "common" })}
            </Button>
          </>
        }
      >
        <form id="team-edit-form" onSubmit={submitEdit} className="space-y-4">
          <Field label={t("fields.name")} htmlFor="edit-name">
            <Input id="edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
          </Field>
          <Field label={t("fields.description")} htmlFor="edit-desc">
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
        title={managed ? t("manage.title", { name: managed.name }) : ""}
        description={managed ? managed.slug : undefined}
      >
        {managed && (
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("manage.membersHeading", { count: members.length })}
            </h3>

            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("manage.noMember")}</p>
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
                        ariaLabel={t("manage.roleOf", { name: u?.username ?? g.subject_sub })}
                        value={g.role}
                        onValueChange={(role) => void changeRole(g, role)}
                        options={roleOptions}
                        className="min-w-0 w-40 shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => void detach(g)}
                        title={t("manage.detach")}
                        aria-label={t("manage.detachUser", { name: u?.username ?? g.subject_sub })}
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
                {t("manage.attachHeading")}
              </p>
              {attachableUsers.length > 0 ? (
                <Select
                  ariaLabel={t("manage.attachUserAria")}
                  value={attachSub}
                  onValueChange={setAttachSub}
                  placeholder={t("manage.attachPlaceholder")}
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
                  placeholder={t("manage.subPlaceholder")}
                />
              )}
              <div className="flex items-center gap-2">
                <Select
                  ariaLabel={t("manage.roleAria")}
                  value={attachRole}
                  onValueChange={setAttachRole}
                  options={ROLE_OPTIONS}
                  className="min-w-0 w-44"
                />
                <Button type="submit" disabled={attaching || !attachSub.trim()} className="ml-auto">
                  {attaching ? t("manage.attaching") : t("manage.attach")}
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
        title={t("delete.title")}
        description={toDelete ? t("delete.description", { name: toDelete.name }) : ""}
        confirmLabel={t("actions.delete", { ns: "common" })}
        destructive
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
