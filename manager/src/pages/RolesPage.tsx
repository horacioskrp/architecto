import { useCallback, useEffect, useMemo, useState } from "react";
import { MdAdd, MdMoreHoriz } from "react-icons/md";

import {
  ApiError,
  assignRole,
  createRole,
  deleteRole,
  listRoles,
  listUsers,
  updateRole,
} from "@/api/client";
import type { Permission, RealmRoles, Role, RolesCatalog, User } from "@/api/types";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import {
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/radix/DropdownMenu";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { DataTable, type Column } from "@/components/DataTable";
import { Badge, Button, ErrorText, Field, Input, PageHeader } from "@/components/ui";

type Modal =
  | { kind: "create" }
  | { kind: "show" | "edit" | "perms" | "assign" | "delete"; role: Role };

function PermChips({ permissions }: { permissions: Permission[] }) {
  if (permissions.length === 0) {
    return <span className="text-[11px] italic text-muted">—</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {permissions.map((p) => (
        <span
          key={p.key}
          title={p.label}
          className="rounded border border-line bg-page px-1.5 py-0.5 font-mono text-[10px] text-muted"
        >
          {p.key}
        </span>
      ))}
    </div>
  );
}

export function RolesPage() {
  const { notify } = useToast();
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
  const catalog = data?.catalog ?? [];

  const closeModal = () => {
    setModal(null);
    setFormError(null);
  };

  function openCreate() {
    setName("");
    setDescription("");
    setFormError(null);
    setModal({ kind: "create" });
  }
  function openEdit(role: Role) {
    setDescription(role.description);
    setFormError(null);
    setModal({ kind: "edit", role });
  }
  function openPerms(role: Role) {
    setPermKeys(role.permissions.map((p) => p.key));
    setFormError(null);
    setModal({ kind: "perms", role });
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

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setFormError(null);
    try {
      await createRole(name.trim(), description.trim() || null);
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
    try {
      await updateRole(modal.role.name, { description: description.trim() });
      notify(`Rôle « ${modal.role.name} » mis à jour.`);
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Mise à jour impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function submitPerms() {
    if (modal?.kind !== "perms") return;
    setBusy(true);
    setFormError(null);
    try {
      await updateRole(modal.role.name, { permissions: permKeys });
      notify(`Permissions de « ${modal.role.name} » enregistrées.`);
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Enregistrement impossible.");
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
        await deleteRole(role.name);
        notify(`Rôle « ${role.name} » supprimé.`);
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : "Suppression impossible.", "error");
      }
    },
    [notify, refresh],
  );

  const togglePerm = (key: string) =>
    setPermKeys((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));

  const columns: Column<Role>[] = [
    {
      key: "name",
      header: "Rôle",
      render: (r) => (
        <div className="flex items-center gap-2">
          <span className="font-mono font-semibold text-ink">{r.name}</span>
          {r.source === "keycloak" ? (
            <Badge tone="slate">Personnalisé</Badge>
          ) : (
            <Badge tone="teal">Intégré</Badge>
          )}
        </div>
      ),
    },
    {
      key: "description",
      header: "Description",
      render: (r) => <span className="text-ink">{r.description}</span>,
    },
    {
      key: "permissions",
      header: "Permissions",
      render: (r) => <PermChips permissions={r.permissions} />,
    },
  ];

  const managed = group?.managed ?? false;

  const rowActions = (role: Role) => (
    <DropdownMenu>
      <DropdownTrigger
        aria-label={`Actions sur ${role.name}`}
        className="grid size-7 place-items-center rounded border border-line bg-white text-ink outline-none transition-colors hover:bg-page focus:border-accent focus:ring-1 focus:ring-accent"
      >
        <MdMoreHoriz className="size-4" />
      </DropdownTrigger>
      <DropdownContent>
        <DropdownItem onSelect={() => setModal({ kind: "show", role })}>Afficher</DropdownItem>
        {managed && (
          <>
            <DropdownItem onSelect={() => void openAssign(role)}>
              Assigner à un utilisateur
            </DropdownItem>
            {role.editable && (
              <>
                <DropdownItem onSelect={() => openEdit(role)}>Éditer la description</DropdownItem>
                <DropdownItem onSelect={() => openPerms(role)}>Permissions…</DropdownItem>
                <DropdownSeparator />
                <DropdownItem tone="danger" onSelect={() => setModal({ kind: "delete", role })}>
                  Supprimer
                </DropdownItem>
              </>
            )}
          </>
        )}
      </DropdownContent>
    </DropdownMenu>
  );

  const showRole = modal?.kind === "show" ? modal.role : null;
  const deleteRole_ = modal?.kind === "delete" ? modal.role : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rôles & permissions"
        subtitle="Rôles de la plateforme, par realm. Le realm manager est en lecture seule ; le realm corp est géré via Keycloak."
      />

      <ErrorText message={loadError} />

      {data && (
        <>
          {/* Onglets par realm */}
          <div className="flex gap-1 border-b border-line" role="tablist">
            {data.realms.map((g) => {
              const active = g.realm === activeRealm;
              return (
                <button
                  key={g.realm}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveRealm(g.realm)}
                  className={
                    "flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors " +
                    (active
                      ? "border-primary text-ink"
                      : "border-transparent text-muted hover:text-ink")
                  }
                >
                  {g.label}
                  <span className="rounded-full bg-page px-1.5 py-0.5 text-[11px] tabular-nums text-muted">
                    {g.roles.length}
                  </span>
                  {!g.managed && <Badge tone="slate">Lecture seule</Badge>}
                </button>
              );
            })}
          </div>

          {group && (
            <DataTable<Role>
              title={group.label}
              columns={columns}
              rows={group.roles}
              getRowId={(r) => r.name}
              searchText={(r) => `${r.name} ${r.description}`}
              searchPlaceholder="Filtrer les rôles…"
              emptyLabel="Aucun rôle."
              actions={rowActions}
              headerAction={
                managed ? (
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
        description="Crée un rôle dans le realm corp (Keycloak)."
        footer={
          <>
            <Button variant="ghost" onClick={closeModal}>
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
          <ErrorText message={formError} />
        </form>
      </Drawer>

      {/* Éditer la description */}
      <Drawer
        open={modal?.kind === "edit"}
        onOpenChange={(o) => !o && closeModal()}
        title={modal?.kind === "edit" ? `Éditer « ${modal.role.name} »` : ""}
        description="Modifie la description du rôle corp."
        footer={
          <>
            <Button variant="ghost" onClick={closeModal}>
              Annuler
            </Button>
            <Button type="submit" form="role-edit-form" disabled={busy}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </>
        }
      >
        <form id="role-edit-form" onSubmit={submitEdit} className="space-y-4">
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

      {/* Permissions */}
      <Drawer
        open={modal?.kind === "perms"}
        onOpenChange={(o) => !o && closeModal()}
        title={modal?.kind === "perms" ? `Permissions de « ${modal.role.name} »` : ""}
        description="Attribue des permissions du catalogue (descriptif, non appliqué par Keycloak)."
        footer={
          <>
            <Button variant="ghost" onClick={closeModal}>
              Annuler
            </Button>
            <Button disabled={busy} onClick={() => void submitPerms()}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          {catalog.map((p) => {
            const checked = permKeys.includes(p.key);
            return (
              <label
                key={p.key}
                className="flex cursor-pointer items-start gap-3 rounded border border-line p-3 hover:bg-page"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => togglePerm(p.key)}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span>
                  <span className="font-mono text-xs text-ink">{p.key}</span>
                  <span className="block text-xs text-muted">{p.label}</span>
                </span>
              </label>
            );
          })}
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
            <Button variant="ghost" onClick={closeModal}>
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

      {/* Afficher (détail) */}
      <Drawer
        open={modal?.kind === "show"}
        onOpenChange={(o) => !o && closeModal()}
        title={showRole ? showRole.name : ""}
        description={showRole ? showRole.realm : ""}
        footer={
          <Button variant="ghost" onClick={closeModal}>
            Fermer
          </Button>
        }
      >
        {showRole && (
          <div className="space-y-4 text-sm">
            <div className="flex gap-2">
              {showRole.source === "keycloak" ? (
                <Badge tone="slate">Personnalisé</Badge>
              ) : (
                <Badge tone="teal">Intégré</Badge>
              )}
              {showRole.editable ? (
                <Badge tone="teal">Éditable</Badge>
              ) : (
                <Badge tone="slate">Lecture seule</Badge>
              )}
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                Description
              </div>
              <p className="text-ink">{showRole.description}</p>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                Permissions
              </div>
              {showRole.permissions.length > 0 ? (
                <ul className="space-y-1">
                  {showRole.permissions.map((p) => (
                    <li key={p.key} className="flex gap-2">
                      <span className="font-mono text-xs text-ink">{p.key}</span>
                      <span className="text-xs text-muted">— {p.label}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs italic text-muted">Aucune permission décrite.</p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={modal?.kind === "delete"}
        onOpenChange={(o) => !o && closeModal()}
        title="Supprimer le rôle ?"
        description={
          deleteRole_
            ? `Le rôle « ${deleteRole_.name} » sera retiré du realm corp (Keycloak). Les utilisateurs qui le portent le perdront.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={() => {
          if (deleteRole_) void confirmDelete(deleteRole_);
          closeModal();
        }}
      />
    </div>
  );
}
