import { useCallback, useEffect, useState } from "react";
import { MdAdd, MdDeleteOutline, MdPersonAddAlt } from "react-icons/md";

import {
  ApiError,
  assignRole,
  createRole,
  deleteRole,
  listRoles,
  listUsers,
} from "@/api/client";
import type { RealmRoles, Role, User } from "@/api/types";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, ErrorText, Field, Input, PageHeader } from "@/components/ui";

export function RolesPage() {
  const { notify } = useToast();
  const [groups, setGroups] = useState<RealmRoles[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Création d'un rôle (realm corp)
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Suppression
  const [toDelete, setToDelete] = useState<Role | null>(null);

  // Assignation à un utilisateur
  const [assignTo, setAssignTo] = useState<Role | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [userId, setUserId] = useState("");
  const [assignBusy, setAssignBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setGroups(await listRoles());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function submitCreate(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setFormError(null);
    try {
      await createRole(name.trim(), description.trim() || null);
      notify(`Rôle « ${name.trim()} » créé.`);
      setName("");
      setDescription("");
      setCreateOpen(false);
      await refresh();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.status === 422
            ? "Nom invalide (lettres, chiffres, . _ : - ; 2 car. min)."
            : err.message
          : "Création impossible.";
      setFormError(msg);
      notify(msg, "error");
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

  const openAssign = useCallback(async (role: Role) => {
    setAssignTo(role);
    setUserId("");
    try {
      setUsers(await listUsers());
    } catch {
      setUsers([]);
    }
  }, []);

  async function submitAssign(): Promise<void> {
    if (!assignTo || !userId) return;
    setAssignBusy(true);
    try {
      await assignRole(userId, assignTo.name);
      const u = users.find((x) => x.id === userId);
      notify(`Rôle « ${assignTo.name} » attribué à ${u?.username ?? userId}.`);
      setAssignTo(null);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Attribution impossible.", "error");
    } finally {
      setAssignBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rôles & permissions"
        subtitle="Rôles de la plateforme, groupés par realm. Le realm manager est en lecture seule ; le realm corp est géré via Keycloak."
      />

      <ErrorText message={loadError} />

      {groups.map((group) => (
        <section key={group.realm} className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">{group.label}</h2>
              <span className="font-mono text-[11px] text-muted">{group.realm}</span>
              {group.managed ? (
                <Badge tone="teal">Géré</Badge>
              ) : (
                <Badge tone="slate">Lecture seule</Badge>
              )}
            </div>
            {group.managed && (
              <Button
                onClick={() => {
                  setFormError(null);
                  setName("");
                  setDescription("");
                  setCreateOpen(true);
                }}
              >
                <MdAdd className="size-4" />
                Créer un rôle
              </Button>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {group.roles.map((role) => (
              <div
                key={role.name}
                className="flex flex-col rounded-lg border border-line bg-card p-4"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-ink">{role.name}</span>
                  {role.source === "keycloak" ? (
                    <Badge tone="slate">Personnalisé</Badge>
                  ) : (
                    <Badge tone="teal">Intégré</Badge>
                  )}
                </div>
                <p className="mb-3 text-xs text-muted">{role.description}</p>

                {role.permissions.length > 0 ? (
                  <ul className="mb-3 flex flex-wrap gap-1.5">
                    {role.permissions.map((p) => (
                      <li
                        key={p.key}
                        title={p.label}
                        className="rounded border border-line bg-page px-1.5 py-0.5 font-mono text-[10px] text-muted"
                      >
                        {p.key}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mb-3 text-[11px] italic text-muted">
                    Permissions non décrites (rôle Keycloak).
                  </p>
                )}

                {group.managed && (
                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <Button variant="secondary" onClick={() => void openAssign(role)}>
                      <MdPersonAddAlt className="size-4" />
                      Assigner
                    </Button>
                    {role.editable && (
                      <Button variant="ghost" onClick={() => setToDelete(role)}>
                        <MdDeleteOutline className="size-4" />
                        Supprimer
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}

      {/* Créer un rôle (realm corp) */}
      <Drawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Créer un rôle"
        description="Crée un rôle dans le realm corp (Keycloak)."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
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

      {/* Assigner un rôle à un utilisateur */}
      <Drawer
        open={assignTo !== null}
        onOpenChange={(o) => {
          if (!o) setAssignTo(null);
        }}
        title={assignTo ? `Assigner « ${assignTo.name} »` : ""}
        description="Attribue ce rôle realm à un utilisateur corp."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssignTo(null)}>
              Annuler
            </Button>
            <Button disabled={!userId || assignBusy} onClick={() => void submitAssign()}>
              {assignBusy ? "Attribution…" : "Assigner"}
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
            options={users.map((u) => ({ value: u.id, label: u.email ? `${u.username} (${u.email})` : u.username }))}
          />
        </Field>
      </Drawer>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
        title="Supprimer le rôle ?"
        description={
          toDelete
            ? `Le rôle « ${toDelete.name} » sera retiré du realm corp (Keycloak). Les utilisateurs qui le portent le perdront.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={() => {
          if (toDelete) void confirmDelete(toDelete);
          setToDelete(null);
        }}
      />
    </div>
  );
}
