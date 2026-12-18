import { useCallback, useEffect, useMemo, useState } from "react";
import { MdAdd } from "react-icons/md";

import { ApiError, createOrg, listOrgs } from "@/api/client";
import type { Org } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { Drawer } from "@/components/radix/Drawer";
import { useToast } from "@/components/radix/Toast";
import { Button, ErrorText, Field, Input, PageHeader } from "@/components/ui";
import { slugify } from "@/lib/slug";

const columns: Column<Org>[] = [
  {
    key: "name",
    header: "Nom",
    render: (o) => (
      <div>
        <div className="font-medium text-ink">{o.name}</div>
        <div className="font-mono text-[11px] text-muted">{o.slug}</div>
      </div>
    ),
  },
  {
    key: "description",
    header: "Description",
    render: (o) => <span className="text-muted">{o.description || "—"}</span>,
  },
];

export function OrgsPage() {
  const { notify } = useToast();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const slug = useMemo(() => slugify(name), [name]);

  const refresh = useCallback(async () => {
    try {
      setOrgs(await listOrgs());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function openDrawer(): void {
    setName("");
    setDescription("");
    setError(null);
    setOpen(true);
  }

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!name.trim() || !slug) return;
    setBusy(true);
    setError(null);
    try {
      await createOrg(slug, name.trim(), description.trim() || null);
      notify(`Team « ${name.trim()} » créée.`);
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
        searchText={(o) => `${o.slug} ${o.name} ${o.description ?? ""}`}
        emptyLabel="Aucune team."
        error={loadError}
        headerAction={
          <Button onClick={openDrawer}>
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
            <Button type="submit" form="team-form" disabled={busy || !slug}>
              {busy ? "Création…" : "Créer la team"}
            </Button>
          </>
        }
      >
        <form id="team-form" onSubmit={submit} className="space-y-4">
          <Field label="Nom" htmlFor="org-name">
            <Input
              id="org-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ACME Corp"
              autoFocus
            />
          </Field>
          <Field label="Description" htmlFor="org-desc">
            <textarea
              id="org-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Rôle de cette team (optionnel)…"
              rows={3}
              className="w-full resize-y rounded border border-line bg-white px-3 py-1.5 text-sm text-ink outline-none transition-colors placeholder:text-muted/60 focus:border-accent focus:ring-1 focus:ring-accent"
            />
          </Field>
          <div className="rounded border border-line bg-page px-3 py-2 text-xs text-muted">
            Slug généré : <span className="font-mono text-ink">{slug || "—"}</span>
          </div>
          <ErrorText message={error} />
        </form>
      </Drawer>
    </div>
  );
}
