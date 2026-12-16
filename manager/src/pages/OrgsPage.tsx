import { useCallback, useEffect, useState } from "react";

import { ApiError, createOrg, listOrgs } from "@/api/client";
import type { Org } from "@/api/types";
import { useToast } from "@/components/radix/Toast";
import { Button, Card, EmptyRow, ErrorText, Field, Input, PageHeader, Table, Td, Th } from "@/components/ui";

export function OrgsPage() {
  const { notify } = useToast();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setOrgs(await listOrgs());
      setError(null);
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
      notify(`Organisation « ${name.trim()} » créée.`);
      setSlug("");
      setName("");
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Création impossible.";
      setError(msg);
      notify(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Organisations" subtitle="Les tenants isolés de la plateforme." />

      <Card title="Nouvelle organisation">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <Field label="Slug" htmlFor="org-slug" className="flex-1">
            <Input id="org-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="acme" />
          </Field>
          <Field label="Nom" htmlFor="org-name" className="flex-1">
            <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="ACME Corp" />
          </Field>
          <Button type="submit" disabled={busy}>
            {busy ? "Création…" : "Créer"}
          </Button>
        </form>
        <ErrorText message={error} />
      </Card>

      <Card title={`${orgs.length} organisation(s)`}>
        <Table
          head={
            <>
              <Th>Slug</Th>
              <Th>Nom</Th>
            </>
          }
        >
          {orgs.length === 0 ? (
            <EmptyRow colSpan={2} label="Aucune organisation." />
          ) : (
            orgs.map((o) => (
              <tr key={o.id}>
                <Td className="font-mono text-xs text-muted">{o.slug}</Td>
                <Td className="text-ink">{o.name}</Td>
              </tr>
            ))
          )}
        </Table>
      </Card>
    </div>
  );
}
