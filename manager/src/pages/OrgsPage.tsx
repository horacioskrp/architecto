import { useCallback, useEffect, useState } from "react";
import { MdAdd } from "react-icons/md";

import { ApiError, createOrg, listOrgs } from "@/api/client";
import type { Org } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { Drawer } from "@/components/radix/Drawer";
import { useToast } from "@/components/radix/Toast";
import { Button, ErrorText, Field, Input, PageHeader } from "@/components/ui";

const columns: Column<Org>[] = [
  { key: "slug", header: "Slug", render: (o) => <span className="font-mono text-xs text-muted">{o.slug}</span> },
  { key: "name", header: "Nom", render: (o) => <span className="text-ink">{o.name}</span> },
];

export function OrgsPage() {
  const { notify } = useToast();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setOrgs(await listOrgs());
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Chargement impossible.", "error");
    }
  }, [notify]);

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
      notify(`Team « ${name.trim()} » créée.`);
      setSlug("");
      setName("");
      setOpen(false);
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
      <PageHeader title="Teams" subtitle="Les teams isolées de la plateforme." />

      <DataTable
        title="Teams"
        columns={columns}
        rows={orgs}
        getRowId={(o) => o.id}
        searchText={(o) => `${o.slug} ${o.name}`}
        emptyLabel="Aucune team."
        headerAction={
          <Button
            onClick={() => {
              setError(null);
              setOpen(true);
            }}
          >
            <MdAdd className="size-4" />
            Créer
          </Button>
        }
      />

      <Drawer
        open={open}
        onOpenChange={setOpen}
        title="Nouvelle team"
        description="Crée un tenant isolé de la plateforme."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="team-form" disabled={busy}>
              {busy ? "Création…" : "Créer la team"}
            </Button>
          </>
        }
      >
        <form id="team-form" onSubmit={submit} className="space-y-4">
          <Field label="Slug" htmlFor="org-slug">
            <Input id="org-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="acme" />
          </Field>
          <Field label="Nom" htmlFor="org-name">
            <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="ACME Corp" />
          </Field>
          <ErrorText message={error} />
        </form>
      </Drawer>
    </div>
  );
}
