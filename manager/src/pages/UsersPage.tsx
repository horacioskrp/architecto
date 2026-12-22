import { useCallback, useEffect, useState } from "react";
import { MdPersonAddAlt, MdVerifiedUser } from "react-icons/md";

import { ApiError, assignRole, inviteUser, listUsers, setUserEnabled } from "@/api/client";
import type { User } from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { Column, DataTable } from "@/components/DataTable";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { Switch } from "@/components/radix/Switch";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";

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

  const makeCopilot = useCallback(
    async (user: User) => {
      try {
        await assignRole(user.id, "copilot-user");
        notify(`Rôle copilot attribué à ${user.username}.`);
      } catch (err) {
        notify(err instanceof ApiError ? err.message : "Action impossible.", "error");
      }
    },
    [notify],
  );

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
        rows={users}
        getRowId={(u) => u.id}
        searchText={(u) => `${u.username} ${u.email ?? ""}`}
        error={loadError}
        emptyLabel="Aucun utilisateur."
        actions={
          canAssign
            ? (u) => (
                <div className="flex items-center justify-end gap-1">
                  <IconButton
                    label="Attribuer le rôle copilot"
                    variant="secondary"
                    icon={<MdVerifiedUser />}
                    onClick={() => void makeCopilot(u)}
                  />
                </div>
              )
            : undefined
        }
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
