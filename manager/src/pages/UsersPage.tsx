import { useCallback, useEffect, useState } from "react";

import { ApiError, assignRole, inviteUser, listUsers, setUserEnabled } from "@/api/client";
import type { User } from "@/api/types";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Switch } from "@/components/radix/Switch";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, Card, EmptyRow, ErrorText, Field, Input, PageHeader, Table, Td, Th } from "@/components/ui";

export function UsersPage() {
  const { notify } = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toDisable, setToDisable] = useState<User | null>(null);

  const refresh = useCallback(async () => {
    try {
      setUsers(await listUsers());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Chargement impossible.");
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
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Invitation impossible.";
      setError(msg);
      notify(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  async function applyEnabled(user: User, enabled: boolean): Promise<void> {
    setError(null);
    try {
      await setUserEnabled(user.id, enabled);
      notify(enabled ? `${user.username} activé.` : `${user.username} désactivé.`);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Action impossible.";
      setError(msg);
      notify(msg, "error");
    }
  }

  function onToggle(user: User, next: boolean): void {
    if (next) void applyEnabled(user, true);
    else setToDisable(user); // désactivation = action sensible -> confirmation
  }

  async function makeCopilot(user: User): Promise<void> {
    setError(null);
    try {
      await assignRole(user.id, "copilot-user");
      notify(`Rôle copilot attribué à ${user.username}.`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Action impossible.";
      setError(msg);
      notify(msg, "error");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Utilisateurs" subtitle="Annuaire du realm corp (via l'Admin API Keycloak)." />

      <Card title="Inviter un utilisateur">
        <form onSubmit={invite} className="flex flex-wrap items-end gap-3">
          <Field label="Nom d'utilisateur" htmlFor="u-name" className="flex-1">
            <Input id="u-name" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="jdupont" />
          </Field>
          <Field label="E-mail" htmlFor="u-email" className="flex-1">
            <Input
              id="u-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="j.dupont@acme.io"
            />
          </Field>
          <Button type="submit" disabled={busy}>
            {busy ? "Invitation…" : "Inviter"}
          </Button>
        </form>
        <ErrorText message={error} />
      </Card>

      <Card title={`${users.length} utilisateur(s)`}>
        <Table
          head={
            <>
              <Th>Utilisateur</Th>
              <Th>Statut</Th>
              <Th className="text-right">Actions</Th>
            </>
          }
        >
          {users.length === 0 ? (
            <EmptyRow colSpan={3} label="Aucun utilisateur." />
          ) : (
            users.map((u) => (
              <tr key={u.id}>
                <Td>
                  <div className="font-medium text-ink">{u.username}</div>
                  {u.email && <div className="text-xs text-muted">{u.email}</div>}
                </Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={u.enabled}
                      onCheckedChange={(next) => onToggle(u, next)}
                      ariaLabel={`Activer ${u.username}`}
                    />
                    {u.enabled ? <Badge tone="teal">Actif</Badge> : <Badge tone="red">Désactivé</Badge>}
                  </div>
                </Td>
                <Td>
                  <div className="flex justify-end">
                    <Button variant="secondary" onClick={() => void makeCopilot(u)}>
                      Rôle copilot
                    </Button>
                  </div>
                </Td>
              </tr>
            ))
          )}
        </Table>
      </Card>

      <ConfirmDialog
        open={toDisable !== null}
        onOpenChange={(open) => {
          if (!open) setToDisable(null);
        }}
        title="Désactiver l'utilisateur ?"
        description={
          toDisable
            ? `${toDisable.username} ne pourra plus se connecter tant qu'il n'est pas réactivé.`
            : ""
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
