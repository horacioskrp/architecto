import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MdAdd,
  MdDeleteOutline,
  MdEdit,
  MdPersonAddAlt1,
  MdTune,
  MdVisibility,
} from "react-icons/md";

import {
  ApiError,
  assignRole,
  createRole,
  deleteRole,
  listRoles,
  listUsers,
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
  User,
} from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { DataTable, type Column } from "@/components/DataTable";
import { Button, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";
import { cn } from "@/lib/cn";

type Modal =
  | { kind: "create" }
  | { kind: "show" | "edit" | "assign" | "delete" | "managePerms"; role: Role };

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
  if (permissions.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucune permission.</p>;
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
  if (resources.length === 0) {
    return <p className="text-xs text-muted-foreground">Aucune ressource pour ce realm.</p>;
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
                {allOn ? "Tout décocher" : "Tout cocher"}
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
                        {isLocked && " · requise"}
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
  const [users, setUsers] = useState<User[]>([]);
  const [userId, setUserId] = useState("");
  // Utilisateurs portant le rôle (détail + garde-fou de suppression). `null` = en cours.
  const [members, setMembers] = useState<RoleMembers | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await listRoles();
      setData(res);
      setActiveRealm((cur) => cur || res.realms[0]?.realm || "");
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
  }, []);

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
  const canAssign = can("users:assign_role");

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
  async function openAssign(role: Role) {
    setUserId("");
    setModal({ kind: "assign", role });
    try {
      setUsers(await listUsers());
    } catch {
      setUsers([]);
    }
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
      notify(`Rôle « ${name.trim()} » créé.`);
      closeModal();
      await refresh();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.status === 422
            ? "Nom invalide (lettres, chiffres, . _ : - ; 2 car. min)."
            : err.message
          : "Création impossible.";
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
      notify(`Rôle « ${renamed ? name.trim() : modal.role.name} » mis à jour.`);
      closeModal();
      await refresh();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.status === 409
            ? "Un rôle porte déjà ce nom."
            : err.status === 422
              ? "Nom invalide (lettres, chiffres, . _ : - ; 2 car. min)."
              : err.message
          : "Mise à jour impossible.";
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
      notify(`Permissions de « ${modal.role.name} » mises à jour.`);
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Mise à jour impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function submitAssign() {
    if (modal?.kind !== "assign" || !userId) return;
    setBusy(true);
    try {
      await assignRole(userId, modal.role.name);
      const u = users.find((x) => x.id === userId);
      notify(`Rôle « ${modal.role.name} » attribué à ${u?.username ?? userId}.`);
      closeModal();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Attribution impossible.", "error");
    } finally {
      setBusy(false);
    }
  }

  const confirmDelete = useCallback(
    async (role: Role) => {
      try {
        await deleteRole(role.realm, role.name);
        notify(`Rôle « ${role.name} » supprimé.`);
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : "Suppression impossible.", "error");
      }
    },
    [notify, refresh],
  );

  const columns: Column<Role>[] = [
    {
      key: "name",
      header: "Rôle",
      render: (r) => (
        <div className="flex items-baseline gap-2">
          <span className="font-mono font-medium text-foreground">{r.name}</span>
          {r.source === "keycloak" && (
            <span className="text-[11px] text-muted-foreground">personnalisé</span>
          )}
        </div>
      ),
    },
    {
      key: "description",
      header: "Description",
      render: (r) => <span className="text-foreground">{r.description}</span>,
    },
    {
      key: "permissions",
      header: "Permissions",
      render: (r) => (
        <span className="inline-flex min-w-[1.75rem] items-center justify-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
          {r.permissions.length}
        </span>
      ),
    },
  ];

  const rowActions = (role: Role) => (
    <div className="flex items-center justify-end gap-1">
      <IconButton
        label="Afficher"
        variant="ghost"
        icon={<MdVisibility />}
        onClick={() => openShow(role)}
      />
      {managed && canAssign && (
        <IconButton
          label="Assigner à un utilisateur"
          variant="secondary"
          icon={<MdPersonAddAlt1 />}
          onClick={() => void openAssign(role)}
        />
      )}
      {managed && role.editable && canUpdate && (
        <IconButton label="Éditer" variant="secondary" icon={<MdEdit />} onClick={() => openEdit(role)} />
      )}
      {managed && role.permissions_editable && canUpdate && (
        <IconButton
          label="Gérer les permissions"
          variant="secondary"
          icon={<MdTune />}
          onClick={() => openManagePerms(role)}
        />
      )}
      {managed && role.editable && canDelete && (
        <IconButton
          label="Supprimer"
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
      <PageHeader
        title="Rôles"
        subtitle="Rôles de la plateforme, par realm. Les permissions (par ressource) pilotent l'accès (console manager et app client)."
      />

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
                  {!g.managed && <span className="ml-2 text-muted-foreground">· lecture seule</span>}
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
              searchPlaceholder="Filtrer les rôles…"
              emptyLabel="Aucun rôle."
              actions={rowActions}
              headerAction={
                managed && canCreate ? (
                  <Button onClick={openCreate}>
                    <MdAdd className="size-4" />
                    Créer un rôle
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
        title="Créer un rôle"
        description={`Crée un rôle personnalisé dans « ${group?.label ?? activeRealm} » (Keycloak).`}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              Annuler
            </Button>
            <Button type="submit" form="role-create-form" disabled={busy}>
              {busy ? "Création…" : "Créer"}
            </Button>
          </>
        }
      >
        <form id="role-create-form" onSubmit={submitCreate} className="space-y-4">
          <Field label="Nom du rôle" htmlFor="role-name">
            <Input
              id="role-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="beta-tester"
            />
          </Field>
          <Field label="Description (optionnelle)" htmlFor="role-desc">
            <Input
              id="role-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Accès anticipé aux nouveautés"
            />
          </Field>
          <div>
            <div className="mb-1 text-sm font-medium text-foreground">Permissions (optionnel)</div>
            <p className="mb-2 text-xs text-muted-foreground">
              Cochez les actions autorisées, par ressource. Modifiables à tout moment ensuite.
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
        title={modal?.kind === "edit" ? `Éditer « ${modal.role.name} »` : ""}
        description="Modifie le nom et la description du rôle. Les permissions se gèrent via « Gérer les permissions »."
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              Annuler
            </Button>
            <Button type="submit" form="role-edit-form" disabled={busy}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </>
        }
      >
        <form id="role-edit-form" onSubmit={submitEdit} className="space-y-5">
          <Field label="Nom du rôle" htmlFor="role-edit-name">
            <Input
              id="role-edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="beta-tester"
            />
          </Field>
          <Field label="Description" htmlFor="role-edit-desc">
            <Input
              id="role-edit-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description du rôle"
            />
          </Field>
          <ErrorText message={formError} />
        </form>
      </Drawer>

      {/* Gérer les permissions : ajout / retrait, par ressource */}
      <Drawer
        open={modal?.kind === "managePerms"}
        onOpenChange={(o) => !o && closeModal()}
        title={modal?.kind === "managePerms" ? `Permissions de « ${modal.role.name} »` : ""}
        description="Ajoutez ou retirez des permissions, par ressource. Elles pilotent l'accès réel."
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              Annuler
            </Button>
            <Button disabled={busy} onClick={() => void submitManagePerms()}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Cochez pour ajouter, décochez pour retirer.</span>
            <span className="tabular-nums">{permKeys.length} sélectionnée(s)</span>
          </div>
          {managedRole?.source === "builtin" && (
            <p className="rounded-md border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              Rôle intégré : son nom et sa description sont figés (catalogue). Seules ses
              permissions sont ajustables ici.
              {lockedPerms.size > 0 && " « roles:update » reste requise (anti-verrouillage)."}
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

      {/* Assigner */}
      <Drawer
        open={modal?.kind === "assign"}
        onOpenChange={(o) => !o && closeModal()}
        title={modal?.kind === "assign" ? `Assigner « ${modal.role.name} »` : ""}
        description="Attribue ce rôle realm à un utilisateur corp."
        footer={
          <>
            <Button variant="secondary" onClick={closeModal}>
              Annuler
            </Button>
            <Button disabled={!userId || busy} onClick={() => void submitAssign()}>
              {busy ? "Attribution…" : "Assigner"}
            </Button>
          </>
        }
      >
        <Field label="Utilisateur" htmlFor="assign-user">
          <Select
            ariaLabel="Utilisateur"
            value={userId}
            onValueChange={setUserId}
            placeholder={users.length ? "Choisir un utilisateur…" : "Aucun utilisateur"}
            className="w-full"
            options={users.map((u) => ({
              value: u.id,
              label: u.email ? `${u.username} (${u.email})` : u.username,
            }))}
          />
        </Field>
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
              Fermer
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
                Éditer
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
                {showRole.source === "keycloak" ? "Personnalisé" : "Intégré"}
              </span>
            </div>

            {/* Cartes de stats */}
            <div className="grid grid-cols-3 gap-3">
              <StatCard value={showRole.permissions.length} label="Permissions" />
              <StatCard
                value={new Set(showRole.permissions.map((p) => resourceOf(p.key))).size}
                label="Ressources"
              />
              <StatCard
                value={members === null ? "…" : members.available ? members.count : "—"}
                label="Utilisateurs"
              />
            </div>

            <div>
              <div className="mb-1 text-sm font-medium text-foreground">Description</div>
              <p className="text-muted-foreground">{showRole.description}</p>
            </div>

            <div>
              <div className="mb-2 text-sm font-medium text-foreground">Permissions</div>
              <PermissionList permissions={showRole.permissions} resources={data?.resources ?? []} />
            </div>

            {members?.available && members.count > 0 && (
              <div>
                <div className="mb-2 text-sm font-medium text-foreground">
                  Utilisateurs ({members.count})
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
        title="Supprimer le rôle ?"
        description={
          deleteTarget
            ? members?.available && members.count > 0
              ? `Attention : ${members.count} utilisateur(s) portent « ${deleteTarget.name} » (${members.users
                  .slice(0, 5)
                  .map((u) => u.username)
                  .join(", ")}${members.count > 5 ? "…" : ""}). Ils le perdront. Le rôle sera retiré du realm (Keycloak).`
              : `Le rôle « ${deleteTarget.name} » sera retiré de son realm (Keycloak). Les utilisateurs qui le portent le perdront.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={() => {
          if (deleteTarget) void confirmDelete(deleteTarget);
          closeModal();
        }}
      />
    </div>
  );
}
