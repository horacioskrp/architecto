import { useCallback, useEffect, useState } from "react";
import { MdAdd } from "react-icons/md";

import { ApiError, grantAccess, listGrants, listOrgs } from "@/api/client";
import type { Grant, Org } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { Drawer } from "@/components/radix/Drawer";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, Card, ErrorText, Field, Input, PageHeader } from "@/components/ui";

const columns: Column<Grant>[] = [
  {
    key: "subject",
    header: "Sujet",
    render: (g) => <span className="font-mono text-xs text-muted">{g.subject_sub}</span>,
  },
  { key: "role", header: "Rôle", render: (g) => <Badge>{g.role}</Badge> },
];

export function GrantsPage() {
  const { notify } = useToast();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [orgSlug, setOrgSlug] = useState("");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [role, setRole] = useState("member");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const loaded = await listOrgs();
        setOrgs(loaded);
        if (loaded.length > 0) setOrgSlug((cur) => cur || loaded[0].slug);
      } catch (err) {
        setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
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
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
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
      setOpen(false);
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
      <PageHeader title="Accès" subtitle="Rattachez des utilisateurs (sub Keycloak) à une team." />

      <Card
        title="Team"
        actions={
          <Select
            ariaLabel="Team"
            value={orgSlug}
            onValueChange={setOrgSlug}
            placeholder="(aucune)"
            options={orgs.map((o) => ({ value: o.slug, label: `${o.name} (${o.slug})` }))}
          />
        }
      >
        <p className="text-sm text-muted">
          Sélectionnez la team dont vous voulez gérer les accès.
        </p>
      </Card>

      <DataTable
        title="Rattachements"
        columns={columns}
        rows={grants}
        getRowId={(g) => g.id}
        searchText={(g) => `${g.subject_sub} ${g.role}`}
        error={loadError}
        emptyLabel={orgSlug ? "Aucun rattachement." : "Sélectionnez une team."}
        headerAction={
          <Button
            disabled={!orgSlug}
            onClick={() => {
              setError(null);
              setOpen(true);
            }}
          >
            <MdAdd className="size-4" />
            Rattacher
          </Button>
        }
      />

      <Drawer
        open={open}
        onOpenChange={setOpen}
        title="Rattacher un accès"
        description="Associe un utilisateur Keycloak à la team sélectionnée."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="grant-form" disabled={busy || !orgSlug}>
              {busy ? "Ajout…" : "Rattacher"}
            </Button>
          </>
        }
      >
        <form id="grant-form" onSubmit={submit} className="space-y-4">
          <Field label="Sujet (sub Keycloak)" htmlFor="grant-sub">
            <Input id="grant-sub" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="uuid…" />
          </Field>
          <Field label="Rôle" htmlFor="grant-role">
            <Input id="grant-role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="member" />
          </Field>
          <ErrorText message={error} />
        </form>
      </Drawer>
    </div>
  );
}
