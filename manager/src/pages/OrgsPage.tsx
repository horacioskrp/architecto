import { useCallback, useEffect, useState } from "react";

import { ApiError, createOrg, listOrgs } from "@/api/client";
import type { Org } from "@/api/types";
import { Button, Card, EmptyRow, ErrorText, Input } from "@/components/ui";

export function OrgsPage() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setOrgs(await listOrgs());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!slug.trim() || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createOrg(slug.trim(), name.trim());
      setSlug("");
      setName("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Création impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Organisations</h1>
        <p className="text-sm text-slate-500">Les tenants isolés de la plateforme.</p>
      </div>

      <Card title="Nouvelle organisation">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <label className="flex-1">
            <span className="mb-1 block text-xs text-slate-500">Slug</span>
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="acme" />
          </label>
          <label className="flex-1">
            <span className="mb-1 block text-xs text-slate-500">Nom</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="ACME Corp" />
          </label>
          <Button type="submit" disabled={busy}>
            {busy ? "Création…" : "Créer"}
          </Button>
        </form>
        <ErrorText message={error} />
      </Card>

      <Card title={`${orgs.length} organisation(s)`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-400">
              <th className="px-3 py-2 font-medium">Slug</th>
              <th className="px-3 py-2 font-medium">Nom</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {orgs.length === 0 ? (
              <EmptyRow colSpan={2} label="Aucune organisation." />
            ) : (
              orgs.map((o) => (
                <tr key={o.id}>
                  <td className="px-3 py-2 font-mono text-xs text-slate-700">{o.slug}</td>
                  <td className="px-3 py-2 text-slate-700">{o.name}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
