import { useCallback, useEffect, useState } from "react";

import { ApiError, grantAccess, listGrants, listOrgs } from "@/api/client";
import type { Grant, Org } from "@/api/types";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, Card, EmptyRow, ErrorText, Field, Input, PageHeader, Table, Td, Th } from "@/components/ui";

export function GrantsPage() {
  const { notify } = useToast();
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
      setError(null);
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
      notify("Accès rattaché.");
      setSubject("");
      await refreshGrants(orgSlug);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Rattachement impossible.";
      setError(msg);
      notify(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Accès" subtitle="Rattachez des utilisateurs (sub Keycloak) à une organisation." />

      <Card
        title="Organisation"
        actions={
          <Select
            ariaLabel="Organisation"
            value={orgSlug}
            onValueChange={setOrgSlug}
            placeholder="(aucune)"
            options={orgs.map((o) => ({ value: o.slug, label: `${o.name} (${o.slug})` }))}
          />
        }
      >
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <Field label="Sujet (sub Keycloak)" htmlFor="grant-sub" className="flex-1">
            <Input id="grant-sub" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="uuid…" />
          </Field>
          <Field label="Rôle" htmlFor="grant-role">
            <Input id="grant-role" value={role} onChange={(e) => setRole(e.target.value)} className="w-32" />
          </Field>
          <Button type="submit" disabled={busy || !orgSlug}>
            {busy ? "Ajout…" : "Rattacher"}
          </Button>
        </form>
        <ErrorText message={error} />
      </Card>

      <Card title={`${grants.length} rattachement(s)`}>
        <Table
          head={
            <>
              <Th>Sujet</Th>
              <Th>Rôle</Th>
            </>
          }
        >
          {grants.length === 0 ? (
            <EmptyRow colSpan={2} label="Aucun rattachement." />
          ) : (
            grants.map((g) => (
              <tr key={g.id}>
                <Td className="font-mono text-xs text-muted">{g.subject_sub}</Td>
                <Td>
                  <Badge>{g.role}</Badge>
                </Td>
              </tr>
            ))
          )}
        </Table>
      </Card>
    </div>
  );
}
