import { useCallback, useEffect, useState } from "react";

import { ApiError, assignRole, inviteUser, listUsers, setUserEnabled } from "@/api/client";
import type { User } from "@/api/types";
import { Badge, Button, Card, EmptyRow, ErrorText, Input } from "@/components/ui";

export function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      setUsername("");
      setEmail("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invitation impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(user: User): Promise<void> {
    setError(null);
    try {
      await setUserEnabled(user.id, !user.enabled);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Action impossible.");
    }
  }

  async function makeCopilot(user: User): Promise<void> {
    setError(null);
    try {
      await assignRole(user.id, "copilot-user");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Action impossible.");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Utilisateurs</h1>
        <p className="text-sm text-slate-500">Annuaire du realm corp (via l&apos;Admin API Keycloak).</p>
      </div>

      <Card title="Inviter un utilisateur">
        <form onSubmit={invite} className="flex flex-wrap items-end gap-3">
          <label className="flex-1">
            <span className="mb-1 block text-xs text-slate-500">Nom d&apos;utilisateur</span>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="jdupont" />
          </label>
          <label className="flex-1">
            <span className="mb-1 block text-xs text-slate-500">E-mail</span>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="j.dupont@acme.io"
            />
          </label>
          <Button type="submit" disabled={busy}>
            {busy ? "Invitation…" : "Inviter"}
          </Button>
        </form>
        <ErrorText message={error} />
      </Card>

      <Card title={`${users.length} utilisateur(s)`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-400">
              <th className="px-3 py-2 font-medium">Utilisateur</th>
              <th className="px-3 py-2 font-medium">Statut</th>
              <th className="px-3 py-2 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.length === 0 ? (
              <EmptyRow colSpan={3} label="Aucun utilisateur." />
            ) : (
              users.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2">
                    <div className="text-slate-800">{u.username}</div>
                    {u.email && <div className="text-xs text-slate-400">{u.email}</div>}
                  </td>
                  <td className="px-3 py-2">
                    {u.enabled ? <Badge tone="green">Actif</Badge> : <Badge tone="red">Désactivé</Badge>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" onClick={() => void makeCopilot(u)}>
                        Rôle copilot
                      </Button>
                      <Button
                        variant={u.enabled ? "danger" : "ghost"}
                        onClick={() => void toggle(u)}
                      >
                        {u.enabled ? "Désactiver" : "Activer"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
