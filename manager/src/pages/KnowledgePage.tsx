import { useCallback, useEffect, useMemo, useState } from "react";
import { MdDeleteOutline, MdUploadFile } from "react-icons/md";

import {
  ApiError,
  deleteKnowledgeSource,
  ingestKnowledge,
  listKnowledgeSources,
  listOrgs,
} from "@/api/client";
import type { KnowledgeSource, Org } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, Card, ErrorText, Field, PageHeader } from "@/components/ui";

const GLOBAL = "global";

const columns: Column<KnowledgeSource>[] = [
  {
    key: "source",
    header: "Source",
    render: (s) => (
      <div>
        <div className="font-medium text-ink">{s.title || s.source}</div>
        <div className="font-mono text-xs text-muted">{s.source}</div>
      </div>
    ),
  },
  {
    key: "chunks",
    header: "Chunks",
    align: "right",
    render: (s) => <Badge>{s.chunk_count}</Badge>,
  },
];

export function KnowledgePage() {
  const { notify } = useToast();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [scope, setScope] = useState(GLOBAL);
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<KnowledgeSource | null>(null);

  const scopeOptions = useMemo(
    () => [
      { value: GLOBAL, label: "Entreprise (tous les employés)" },
      ...orgs.map((o) => ({ value: o.slug, label: `${o.name} (${o.slug})` })),
    ],
    [orgs],
  );

  const scopeLabel = scope === GLOBAL ? "la base entreprise (tous les employés)" : `la team « ${scope} »`;

  useEffect(() => {
    void (async () => {
      try {
        setOrgs(await listOrgs());
      } catch {
        // La liste des teams est optionnelle : le scope global reste disponible.
      }
    })();
  }, []);

  const refresh = useCallback(async (current: string) => {
    try {
      setSources(await listKnowledgeSources(current));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Chargement impossible.");
    }
  }, []);

  useEffect(() => {
    void refresh(scope);
  }, [scope, refresh]);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await ingestKnowledge(scope, files);
      const parts = [`${res.processed} traité(s)`, `${res.chunks} chunks`];
      if (res.skipped_unchanged) parts.push(`${res.skipped_unchanged} inchangé(s)`);
      if (res.rejected.length) parts.push(`${res.rejected.length} rejeté(s)`);
      notify(`Ingestion terminée : ${parts.join(", ")}.`);
      if (res.rejected.length) notify(`Rejeté(s) : ${res.rejected.join(", ")}`, "error");
      setFiles([]);
      setOpen(false);
      await refresh(scope);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Ingestion impossible.";
      setError(msg);
      notify(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  const remove = useCallback(
    async (s: KnowledgeSource) => {
      try {
        await deleteKnowledgeSource(scope, s.source);
        notify(`Source supprimée : ${s.title || s.source}.`);
        await refresh(scope);
      } catch (err) {
        notify(err instanceof ApiError ? err.message : "Suppression impossible.", "error");
      }
    },
    [scope, notify, refresh],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connaissances"
        subtitle="Alimentez la base RAG utilisée par le copilote des employés (documents .md, .txt, .pdf)."
      />

      <Card
        title="Portée"
        actions={
          <Select
            ariaLabel="Portée de la base de connaissances"
            value={scope}
            onValueChange={setScope}
            options={scopeOptions}
          />
        }
      >
        <p className="text-sm text-muted">
          Les documents de la portée <strong className="text-ink">Entreprise</strong> sont lus par tous les
          employés ; ceux d'une team ne le sont que par ses membres. La portée choisie s'applique à la liste, à
          l'ingestion et à la suppression ci-dessous.
        </p>
      </Card>

      <DataTable
        title="Sources"
        columns={columns}
        rows={sources}
        getRowId={(s) => s.source}
        searchText={(s) => `${s.title} ${s.source}`}
        error={loadError}
        emptyLabel="Aucun document dans cette portée."
        actions={(s) => (
          <Button variant="danger" onClick={() => setToDelete(s)}>
            <MdDeleteOutline className="size-4" />
            Supprimer
          </Button>
        )}
        headerAction={
          <Button
            onClick={() => {
              setError(null);
              setFiles([]);
              setOpen(true);
            }}
          >
            <MdUploadFile className="size-4" />
            Ingérer
          </Button>
        }
      />

      <Drawer
        open={open}
        onOpenChange={setOpen}
        title="Ingérer des documents"
        description={`Les fichiers alimenteront ${scopeLabel}.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="ingest-form" disabled={busy || files.length === 0}>
              {busy ? "Ingestion…" : `Ingérer ${files.length || ""}`.trim()}
            </Button>
          </>
        }
      >
        <form id="ingest-form" onSubmit={submit} className="space-y-4">
          <Field label="Fichiers (.md, .txt, .pdf)" htmlFor="ingest-files">
            <input
              id="ingest-files"
              type="file"
              multiple
              accept=".md,.txt,.pdf,text/markdown,text/plain,application/pdf"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              className="w-full rounded border border-line bg-white px-3 py-1.5 text-sm text-ink outline-none file:mr-3 file:rounded file:border-0 file:bg-primary file:px-3 file:py-1 file:text-sm file:font-semibold file:text-primary-fg hover:file:bg-primary-hover focus:border-accent focus:ring-1 focus:ring-accent"
            />
          </Field>
          {files.length > 0 && (
            <ul className="space-y-1 text-xs text-muted">
              {files.map((f) => (
                <li key={f.name} className="font-mono">
                  {f.name} <span className="text-muted/70">({Math.ceil(f.size / 1024)} Ko)</span>
                </li>
              ))}
            </ul>
          )}
          <ErrorText message={error} />
        </form>
      </Drawer>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
        title="Supprimer la source ?"
        description={
          toDelete
            ? `« ${toDelete.title || toDelete.source} » et ses ${toDelete.chunk_count} chunks seront retirés de ${scopeLabel}.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={() => {
          if (toDelete) void remove(toDelete);
          setToDelete(null);
        }}
      />
    </div>
  );
}
