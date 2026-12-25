import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MdAdd, MdDeleteOutline, MdEdit, MdTune, MdVisibility } from "react-icons/md";

import {
  ApiError,
  createRole,
  deleteRole,
  listRoles,
  roleMembers,
  updateRole,
} from "@/api/client";
import type {
  Permission,
  RealmRoles,
  Resource,
  Role,
  RoleMembers,
  RolesCatalog,
} from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { useToast } from "@/components/radix/Toast";
import { DataTable, type Column } from "@/components/DataTable";
import { Button, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";
import { cn } from "@/lib/cn";

type Modal =
  | { kind: "create" }
  | { kind: "show" | "edit" | "delete" | "managePerms"; role: Role };

/** Ressource d'une clé `ressource:action` (préfixe avant les deux-points). */
const resourceOf = (key: string) => key.split(":", 1)[0];

/** Liste de permissions groupée par ressource (utilisée dans Afficher). */
function PermissionList({
  permissions,
  resources,
}: {
  permissions: Permission[];
  resources: Resource[];
}) {
  const { t } = useTranslation("roles");
  if (permissions.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("permList.empty")}</p>;
  }
  const labelFor = new Map(resources.map((r) => [r.key, r.label]));
  const groups = new Map<string, Permission[]>();
  for (const p of permissions) {
    const g = resourceOf(p.key);
    (groups.get(g) ?? groups.set(g, []).get(g)!).push(p);
  }
  return (
    <div className="space-y-3">
      {[...groups.entries()].map(([res, perms]) => (
        <div key={res} className="rounded-lg border">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {labelFor.get(res) ?? res}
          </div>
          <ul className="divide-y">
            {perms.map((p) => (
              <li key={p.key} className="flex flex-col gap-0.5 px-3 py-2">
                <span className="font-mono text-xs text-foreground">{p.key}</span>
                <span className="text-xs text-muted-foreground">{p.label}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Éditeur de permissions groupé par ressource (sections + cases par action). */
function PermissionEditor({
  resources,
  selected,
  onToggle,
  onToggleResource,
  locked,
}: {
  resources: Resource[];
  selected: string[];
  onToggle: (key: string) => void;
  onToggleResource: (keys: string[], allOn: boolean) => void;
  // Permissions imposées (cochées + non décochables), ex. garde-fou platform-admin.
  locked?: Set<string>;
}) {
  const { t } = useTranslation("roles");
  if (resources.length === 0) {
    return <p className="text-xs text-muted-foreground">{t("editor.noResource")}</p>;
  }
  const lockedSet = locked ?? new Set<string>();
  const set = new Set(selected);
  return (
    <div className="space-y-3">
      {resources.map((res) => {
        const keys = res.actions.map((a) => a.key);
        const togglable = keys.filter((k) => !lockedSet.has(k));
        const allOn = keys.every((k) => set.has(k) || lockedSet.has(k));
        return (
          <div key={res.key} className="rounded-lg border">
            <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {res.label}
              </span>
              <button
                type="button"
                disabled={togglable.length === 0}
                onClick={() => onToggleResource(togglable, !allOn)}
                className="text-xs font-medium text-brand hover:underline disabled:opacity-40 disabled:no-underline"
              >
                {allOn ? t("editor.uncheckAll") : t("editor.checkAll")}
              </button>
            </div>
            <div className="grid gap-2 p-2 sm:grid-cols-2">
              {res.actions.map((a) => {
                const isLocked = lockedSet.has(a.key);
                return (
                  <label
                    key={a.key}
                    className={cn(
                      "flex items-start gap-2.5 rounded-md border p-2.5 transition-colors",
                      isLocked
                        ? "cursor-not-allowed bg-muted/40"
                        : "cursor-pointer hover:bg-accent",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={set.has(a.key) || isLocked}
                      disabled={isLocked}
                      onChange={() => !isLocked && onToggle(a.key)}
                      className="mt-0.5 size-4 accent-primary disabled:opacity-60"
                    />
                    <span>
                      <span className="font-mono text-xs text-foreground">{a.key}</span>
                      <span className="block text-xs text-muted-foreground">
                        {a.label}
                        {isLocked && t("editor.required")}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Petite carte de statistique (détail d'un rôle). */
function StatCard({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="rounded-lg border bg-muted/40 p-3 text-center">
      <div className="text-2xl font-semibold tabular-nums text-foreground">{value}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

export function RolesPage() {
  const { t } = useTranslation("roles");
  const { notify } = useToast();
  const { can } = usePermissions();
  const [data, setData] = useState<RolesCatalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeRealm, setActiveRealm] = useState<string>("");
  const [modal, setModal] = useState<Modal | null>(null);
  const [busy, setBusy] = useState(false);

  // Champs de formulaire (partagés selon le modal ouvert).
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permKeys, setPermKeys] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  // Utilisateurs portant le rôle (détail + garde-fou de suppression). `null` = en cours.
  const [members, setMembers] = useState<RoleMembers | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await listRoles();
      setData(res);
      setActiveRealm((cur) => cur || res.realms[0]?.realm || "");
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : t("errors.load"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const group: RealmRoles | undefined = useMemo(
    () => data?.realms.find((r) => r.realm === activeRealm),
    [data, activeRealm],
  );
  const managed = group?.managed ?? false;
  // Ressources (actions attribuables) du realm actif, pour l'éditeur.
  const realmResources = useMemo(
    () => (data?.resources ?? []).filter((r) => r.realm === activeRealm),
    [data, activeRealm],
  );
  const canCreate = can("roles:create");
  const canUpdate = can("roles:update");
  const canDelete = can("roles:delete");

  // Garde-fou : « platform-admin » doit conserver roles:update (anti-verrouillage).
  const managedRole = modal?.kind === "managePerms" ? modal.role : null;
  const lockedPerms = useMemo(
    () => (managedRole?.name === "platform-admin" ? new Set(["roles:update"]) : new Set<string>()),
    [managedRole],
  );

  const closeModal = () => {
    setModal(null);
    setFormError(null);
  };

  const loadMembers = useCallback(async (role: Role) => {
    setMembers(null);
    try {
      setMembers(await roleMembers(role.realm, role.name));
    } catch {
      setMembers({ realm: role.realm, name: role.name, available: false, count: 0, users: [] });
    }
  }, []);

  function openShow(role: Role) {
    setModal({ kind: "show", role });
    void loadMembers(role);
  }
  function openDelete(role: Role) {
    setModal({ kind: "delete", role });
    void loadMembers(role);
  }
  function openCreate() {
    setName("");
    setDescription("");
    setPermKeys([]);
    setFormError(null);
    setModal({ kind: "create" });
  }
  function openEdit(role: Role) {
    setName(role.name);
    setDescription(role.description);
    setFormError(null);
    setModal({ kind: "edit", role });
  }
  function openManagePerms(role: Role) {
    setPermKeys(role.permissions.map((p) => p.key));
    setFormError(null);
    setModal({ kind: "managePerms", role });
  }
  const togglePerm = (key: string) =>
    setPermKeys((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));
  const toggleResource = (keys: string[], allOn: boolean) =>
    setPermKeys((cur) => {
      const set = new Set(cur);
      for (const k of keys) {
        if (allOn) set.add(k);
        else set.delete(k);
      }
      return [...set];
    });

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setFormError(null);
    try {
      await createRole(
        activeRealm,
        name.trim(),
        description.trim() || null,
        permKeys.length ? permKeys : undefined,
      );
      notify(t("toast.created", { name: name.trim() }));
      closeModal();
      await refresh();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.status === 422
            ? t("errors.invalidName")
            : err.message
          : t("errors.create");
      setFormError(msg);
    } finally {
      setBusy(false);
    }
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (modal?.kind !== "edit") return;
    setBusy(true);
    setFormError(null);
    const renamed = name.trim() && name.trim() !== modal.role.name;
    try {
      await updateRole(modal.role.realm, modal.role.name, {
        new_name: renamed ? name.trim() : undefined,
        description: description.trim(),
      });
      notify(t("toast.updated", { name: renamed ? name.trim() : modal.role.name }));
      closeModal();
      await refresh();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.status === 409
            ? t("errors.nameConflict")
            : err.status === 422
              ? t("errors.invalidName")
              : err.message
          : t("errors.update");
      setFormError(msg);
    } finally {
      setBusy(false);
    }
  }

  async function submitManagePerms() {
    if (modal?.kind !== "managePerms") return;
    setBusy(true);
    setFormError(null);
    // On impose les permissions verrouillées (garde-fou) dans l'envoi.
    const perms = [...new Set([...permKeys, ...lockedPerms])];
    try {
      await updateRole(modal.role.realm, modal.role.name, { permissions: perms });
      notify(t("toast.permsUpdated", { name: modal.role.name }));
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : t("errors.update"));
    } finally {
      setBusy(false);
    }
  }

  const confirmDelete = useCallback(
    async (role: Role) => {
      try {
        await deleteRole(role.realm, role.name);
        notify(t("toast.deleted", { name: role.name }));
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : t("errors.delete"), "error");
      }
    },
    [notify, refresh, t],
  );

  const columns: Column<Role>[] = useMemo(
    () => [
      {
        key: "name",
        header: t("columns.role"),
        render: (r) => (
          <div className="flex items-baseline gap-2">
            <span className="font-mono font-medium text-foreground">{r.name}</span>
            {r.source === "keycloak" && (
              <span className="text-[11px] text-muted-foreground">{t("source.customShort")}</span>
            )}
          </div>
        ),
      },
      {
        key: "description",
        header: t("columns.description"),
        render: (r) => <span className="text-foreground">{r.description}</span>,
      },
      {
        key: "permissions",
        header: t("columns.permissions"),
        render: (r) => (
          <span className="inline-flex min-w-[1.75rem] items-center justify-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
            {r.permissions.length}
          </span>
        ),
      },
    ],
    [t],
  );

  const rowActions = (role: Role) => (
    <div className="flex items-center justify-end gap-1">
      <IconButton
        label={t("actions.show")}
        variant="ghost"
        icon={<MdVisibility />}
        onClick={() => openShow(role)}
      />
      {managed && role.editable && canUpdate && (
        <IconButton label={t("actions.edit")} variant="secondary" icon={<MdEdit />} onClick={() => openEdit(role)} />
      )}
      {managed && role.permissions_editable && canUpdate && (
        <IconButton
          label={t("actions.managePerms")}
          variant="secondary"
          icon={<MdTune />}
          onClick={() => openManagePerms(role)}
        />
      )}
      {managed && role.editable && canDelete && (
        <IconButton
          label={t("actions.delete")}
          variant="danger"
          icon={<MdDeleteOutline />}
          onClick={() => openDelete(role)}
        />
      )}
    </div>
  );

  const showRole = modal?.kind === "show" ? modal.role : null;
  const deleteTarget = modal?.kind === "delete" ? modal.role : null;

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <ErrorText message={loadError} />

      {data && (
        <>
          {/* Onglets par realm */}
          <div className="flex gap-1 border-b" role="tablist">
            {data.realms.map((g) => {
              const active = g.realm === activeRealm;
              return (
                <button
                  key={g.realm}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveRealm(g.realm)}
                  className={cn(
                    "-mb-px border-b-2 px-3 pb-2.5 pt-1 text-sm transition-colors",
                    active
                      ? "border-brand font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {g.label}
                  <span className="ml-1.5 tabular-nums text-muted-foreground">{g.roles.length}</span>
                  {!g.managed && <span className="ml-2 text-muted-foreground">· {t("readonly")}</span>}
                </button>
              );
            })}
          </div>

          {group && (
            <DataTable<Role>
              columns={columns}
              rows={group.roles}
              getRowId={(r) => r.name}
              searchText={(r) => `${r.name} ${r.description}`}
              searchPlaceholder={t("table.searchPlaceholder")}
              emptyLabel={t("table.empty")}
              actions={rowActions}
              headerAction={
                managed && canCreate ? (
                  <Button onClick={openCreate}>
                    <MdAdd className="size-4" />
                    {t("actions.create")}
                  </Button>
                ) : undefined
              }
            />
          )}
        </>
      )}

      {/* Créer un rôle */}
      <Drawer
        open={modal?.kind === "create"}
        onOpenChange={(o) => !o && closeModal()}
        title={t("create.title")}
        description={t("create.subtitle", { realm: group?.label ?? activeRealm })}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="role-create-form" disabled={busy}>
              {busy ? t("create.submitting") : t("create.submit")}
            </Button>
          </>
        }
      >
        <form id="role-create-form" onSubmit={submitCreate} className="space-y-4">
          <Field label={t("fields.name")} htmlFor="role-name">
            <Input
              id="role-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("fields.namePlaceholder")}
            />
          </Field>
          <Field label={t("fields.descriptionOptional")} htmlFor="role-desc">
            <Input
              id="role-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("fields.descPlaceholderCreate")}
            />
          </Field>
          <div>
            <div className="mb-1 text-sm font-medium text-foreground">{t("create.permsTitle")}</div>
            <p className="mb-2 text-xs text-muted-foreground">
              {t("create.permsHint")}
            </p>
            <PermissionEditor
              resources={realmResources}
              selected={permKeys}
              onToggle={togglePerm}
              onToggleResource={toggleResource}
            />
          </div>
          <ErrorText message={formError} />
        </form>
      </Drawer>

      {/* Éditer : nom + description */}
      <Drawer
        open={modal?.kind === "edit"}
        onOpenChange={(o) => !o && closeModal()}
        title={modal?.kind === "edit" ? t("edit.title", { name: modal.role.name }) : ""}
        description={t("edit.subtitle")}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="role-edit-form" disabled={busy}>
              {busy ? t("actions.saving", { ns: "common" }) : t("actions.save", { ns: "common" })}
            </Button>
          </>
        }
      >
        <form id="role-edit-form" onSubmit={submitEdit} className="space-y-5">
          <Field label={t("fields.name")} htmlFor="role-edit-name">
            <Input
              id="role-edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("fields.namePlaceholder")}
            />
          </Field>
          <Field label={t("fields.description")} htmlFor="role-edit-desc">
            <Input
              id="role-edit-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("fields.descPlaceholderEdit")}
            />
          </Field>
          <ErrorText message={formError} />
        </form>
      </Drawer>

      {/* Gérer les permissions : ajout / retrait, par ressource */}
      <Drawer
        open={modal?.kind === "managePerms"}
        onOpenChange={(o) => !o && closeModal()}
        title={modal?.kind === "managePerms" ? t("managePerms.title", { name: modal.role.name }) : ""}
        description={t("managePerms.subtitle")}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button disabled={busy} onClick={() => void submitManagePerms()}>
              {busy ? t("actions.saving", { ns: "common" }) : t("actions.save", { ns: "common" })}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{t("managePerms.hint")}</span>
            <span className="tabular-nums">{t("managePerms.selectedCount", { count: permKeys.length })}</span>
          </div>
          {managedRole?.source === "builtin" && (
            <p className="rounded-md border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              {t("managePerms.builtinNote")}
              {lockedPerms.size > 0 && t("managePerms.lockedNote")}
            </p>
          )}
          <PermissionEditor
            resources={realmResources}
            selected={permKeys}
            onToggle={togglePerm}
            onToggleResource={toggleResource}
            locked={lockedPerms}
          />
          <ErrorText message={formError} />
        </div>
      </Drawer>

      {/* Afficher (détail enrichi) */}
      <Drawer
        open={modal?.kind === "show"}
        onOpenChange={(o) => !o && closeModal()}
        title={showRole ? showRole.name : ""}
        description={showRole ? (group?.label ?? showRole.realm) : ""}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              {t("actions.close", { ns: "common" })}
            </Button>
            {showRole && managed && showRole.editable && canUpdate && (
              <Button
                onClick={() => {
                  const r = showRole;
                  closeModal();
                  openEdit(r);
                }}
              >
                <MdEdit className="size-4" />
                {t("actions.edit")}
              </Button>
            )}
          </>
        }
      >
        {showRole && (
          <div className="space-y-5 text-sm">
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                {group?.label ?? showRole.realm}
              </span>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                {showRole.source === "keycloak" ? t("source.custom") : t("source.builtin")}
              </span>
            </div>

            {/* Cartes de stats */}
            <div className="grid grid-cols-3 gap-3">
              <StatCard value={showRole.permissions.length} label={t("show.stats.permissions")} />
              <StatCard
                value={new Set(showRole.permissions.map((p) => resourceOf(p.key))).size}
                label={t("show.stats.resources")}
              />
              <StatCard
                value={members === null ? "…" : members.available ? members.count : "—"}
                label={t("show.stats.users")}
              />
            </div>

            <div>
              <div className="mb-1 text-sm font-medium text-foreground">{t("show.description")}</div>
              <p className="text-muted-foreground">{showRole.description}</p>
            </div>

            <div>
              <div className="mb-2 text-sm font-medium text-foreground">{t("show.permissions")}</div>
              <PermissionList permissions={showRole.permissions} resources={data?.resources ?? []} />
            </div>

            {members?.available && members.count > 0 && (
              <div>
                <div className="mb-2 text-sm font-medium text-foreground">
                  {t("show.usersHeading", { count: members.count })}
                </div>
                <ul className="divide-y rounded-lg border">
                  {members.users.map((u) => (
                    <li key={u.id} className="flex flex-col gap-0.5 px-3 py-2">
                      <span className="text-xs font-medium text-foreground">{u.username}</span>
                      {u.email && <span className="text-xs text-muted-foreground">{u.email}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={modal?.kind === "delete"}
        onOpenChange={(o) => !o && closeModal()}
        title={t("delete.title")}
        description={
          deleteTarget
            ? members?.available && members.count > 0
              ? t("delete.descriptionWithUsers", {
                  count: members.count,
                  name: deleteTarget.name,
                  names:
                    members.users
                      .slice(0, 5)
                      .map((u) => u.username)
                      .join(", ") + (members.count > 5 ? "…" : ""),
                })
              : t("delete.description", { name: deleteTarget.name })
            : ""
        }
        confirmLabel={t("actions.delete", { ns: "common" })}
        destructive
        onConfirm={() => {
          if (deleteTarget) void confirmDelete(deleteTarget);
          closeModal();
        }}
      />
    </div>
  );
}
