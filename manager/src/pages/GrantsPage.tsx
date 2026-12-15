import { useCallback, useEffect, useState } from "react";

import { ApiError, grantAccess, listGrants, listOrgs } from "@/api/client";
import type { Grant, Org } from "@/api/types";
import { Badge, Button, Card, EmptyRow, ErrorText, Input } from "@/components/ui";

export function GrantsPage() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [orgSlug, setOrgSlug] = useState("");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [subject, setSubject] = useState("");
  const [role, setRole] = useState("member");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const loaded = await listOrgs();
        setOrgs(loaded);
        if (loaded.length > 0) setOrgSlug((cur) => cur || loaded[0].slug);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Chargement impossible.");
      }
    })();
  }, []);

  const refreshGrants = useCallback(async (slug: string) => {
    if (!slug) {
      setGrants([]);
      return;
    }
    try {
      setGrants(await listGrants(slug));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
  }, []);

  useEffect(() => {
    void refreshGrants(orgSlug);
  }, [orgSlug, refreshGrants]);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!orgSlug || !subject.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await grantAccess(orgSlug, subject.trim(), role.trim() || "member");
      setSubject("");
      await refreshGrants(orgSlug);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Rattachement impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Accès</h1>
        <p className="text-sm text-slate-500">
          Rattachez des utilisateurs (sub Keycloak) à une organisation.
        </p>
      </div>

      <Card
        title="Organisation"
        actions={
          <select
            value={orgSlug}
            onChange={(e) => setOrgSlug(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
          >
            {orgs.length === 0 && <option value="">(aucune)</option>}
            {orgs.map((o) => (
              <option key={o.id} value={o.slug}>
                {o.name} ({o.slug})
              </option>
            ))}
          </select>
        }
      >
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <label className="flex-1">
            <span className="mb-1 block text-xs text-slate-500">Sujet (sub Keycloak)</span>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="uuid…" />
          </label>
          <label>
            <span className="mb-1 block text-xs text-slate-500">Rôle</span>
            <Input value={role} onChange={(e) => setRole(e.target.value)} className="w-32" />
          </label>
          <Button type="submit" disabled={busy || !orgSlug}>
            {busy ? "Ajout…" : "Rattacher"}
          </Button>
        </form>
        <ErrorText message={error} />
      </Card>

      <Card title={`${grants.length} rattachement(s)`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-400">
              <th className="px-3 py-2 font-medium">Sujet</th>
              <th className="px-3 py-2 font-medium">Rôle</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {grants.length === 0 ? (
              <EmptyRow colSpan={2} label="Aucun rattachement." />
            ) : (
              grants.map((g) => (
                <tr key={g.id}>
                  <td className="px-3 py-2 font-mono text-xs text-slate-700">{g.subject_sub}</td>
                  <td className="px-3 py-2">
                    <Badge>{g.role}</Badge>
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
