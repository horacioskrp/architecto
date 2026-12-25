import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  MdChevronLeft,
  MdChevronRight,
  MdDeleteOutline,
  MdEdit,
  MdUploadFile,
  MdVisibility,
} from "react-icons/md";

import {
  ApiError,
  deleteKnowledgeSource,
  editKnowledgeSource,
  getKnowledgeSourceDetail,
  ingestKnowledge,
  listIngestionJobs,
  listKnowledgeSources,
  listOrgs,
} from "@/api/client";
import { GLOBAL_SCOPE, isAccepted } from "@/api/types";
import { localeTag } from "@/i18n";
import { usePermissions } from "@/auth/permissions";
import type { IngestionJob, KnowledgeSource, KnowledgeSourceDetail, Org } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { Modal } from "@/components/radix/Modal";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, Card, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";

function jobStatusBadge(status: IngestionJob["status"], t: TFunction<"knowledge">) {
  switch (status) {
    case "pending":
      return <Badge tone="slate">{t("jobStatus.pending")}</Badge>;
    case "running":
      return <Badge tone="teal">{t("jobStatus.running")}</Badge>;
    case "succeeded":
      return <Badge tone="teal">{t("jobStatus.succeeded")}</Badge>;
    case "failed":
      return <Badge tone="red">{t("jobStatus.failed")}</Badge>;
  }
}

const GLOBAL = "global"; // valeur d'API ; le backend la traduit en GLOBAL_SCOPE.
const ALL = "__filter_all__"; // valeur du filtre « toutes les portées ».

// org_id effectif (ce que renvoie l'API) → paramètre `scope` attendu par l'API.
const apiScope = (orgId: string): string => (orgId === GLOBAL_SCOPE ? GLOBAL : orgId);

function fmtDate(iso: string | null, locale: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString(locale, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function KnowledgePage() {
  const { t, i18n } = useTranslation("knowledge");
  const locale = localeTag(i18n.language);
  const { notify } = useToast();
  const { can } = usePermissions();
  const canIngest = can("knowledge:ingest");
  const canUpdate = can("knowledge:update");
  const canDelete = can("knowledge:delete");
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scopeFilter, setScopeFilter] = useState(ALL);

  // Jobs d'ingestion (traitement en arrière-plan)
  const [jobs, setJobs] = useState<IngestionJob[]>([]);

  // Tiroir d'ingestion
  const [ingestOpen, setIngestOpen] = useState(false);
  const [ingestScope, setIngestScope] = useState(GLOBAL);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Tiroir d'édition
  const [editing, setEditing] = useState<KnowledgeSource | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editScope, setEditScope] = useState(GLOBAL);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Tiroir d'affichage (métadonnées)
  const [viewing, setViewing] = useState<KnowledgeSource | null>(null);
  const [detail, setDetail] = useState<KnowledgeSourceDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Modal de navigation dans les chunks
  const [chunkOf, setChunkOf] = useState<KnowledgeSource | null>(null);
  const [chunkDetail, setChunkDetail] = useState<KnowledgeSourceDetail | null>(null);
  const [chunkIdx, setChunkIdx] = useState(0);
  const [chunkError, setChunkError] = useState<string | null>(null);

  const [toDelete, setToDelete] = useState<KnowledgeSource | null>(null);

  const orgName = useCallback(
    (slug: string) => orgs.find((o) => o.slug === slug)?.name ?? slug,
    [orgs],
  );

  // Portées cibles pour l'ingestion et le déplacement.
  const scopeOptions = useMemo(
    () => [
      { value: GLOBAL, label: t("companyScope") },
      ...orgs.map((o) => ({ value: o.slug, label: `${o.name} (${o.slug})` })),
    ],
    [orgs, t],
  );

  // Options du filtre : toutes + les portées effectivement présentes dans la liste.
  const filterOptions = useMemo(() => {
    const present = Array.from(new Set(sources.map((s) => s.scope)));
    return [
      { value: ALL, label: t("allScopes") },
      ...present.map((sc) => ({
        value: sc,
        label: sc === GLOBAL_SCOPE ? t("company") : orgName(sc),
      })),
    ];
  }, [sources, orgName, t]);

  const rows = useMemo(
    () => (scopeFilter === ALL ? sources : sources.filter((s) => s.scope === scopeFilter)),
    [sources, scopeFilter],
  );

  const scopeHint = (scope: string) =>
    scope === GLOBAL ? t("scopeHint.company") : t("scopeHint.team", { scope });

  useEffect(() => {
    void (async () => {
      try {
        setOrgs(await listOrgs());
      } catch {
        // La liste des teams est optionnelle : la portée globale reste disponible.
      }
    })();
  }, []);

  const refresh = useCallback(async () => {
    try {
      setSources(await listKnowledgeSources());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : t("errors.load"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const refreshJobs = useCallback(async () => {
    try {
      setJobs(await listIngestionJobs());
    } catch {
      // Les jobs sont optionnels (mode synchrone) : on n'alerte pas.
    }
  }, []);

  useEffect(() => {
    void refreshJobs();
  }, [refreshJobs]);

  const activeJobs = useMemo(
    () => jobs.filter((j) => j.status === "pending" || j.status === "running").length,
    [jobs],
  );

  // Quand le dernier job actif se termine, on recharge la liste des sources.
  const prevActive = useRef(0);
  useEffect(() => {
    if (prevActive.current > 0 && activeJobs === 0) void refresh();
    prevActive.current = activeJobs;
  }, [activeJobs, refresh]);

  // Polling tant qu'une ingestion est en cours (sinon rien).
  useEffect(() => {
    if (activeJobs === 0) return;
    const id = setInterval(() => void refreshJobs(), 2000);
    return () => clearInterval(id);
  }, [activeJobs, refreshJobs]);

  const openChunks = useCallback(async (s: KnowledgeSource) => {
    setChunkOf(s);
    setChunkDetail(null);
    setChunkIdx(0);
    setChunkError(null);
    try {
      setChunkDetail(await getKnowledgeSourceDetail(apiScope(s.scope), s.source));
    } catch (err) {
      setChunkError(err instanceof ApiError ? err.message : t("errors.load"));
    }
  }, [t]);

  const columns: Column<KnowledgeSource>[] = useMemo(
    () => [
      {
        key: "source",
        header: t("columns.source"),
        render: (s) => (
          <div>
            <div className="font-medium text-foreground">{s.title || s.source}</div>
            <div className="font-mono text-xs text-muted-foreground">{s.source}</div>
          </div>
        ),
      },
      {
        key: "scope",
        header: t("columns.scope"),
        render: (s) =>
          s.scope === GLOBAL_SCOPE ? (
            <Badge tone="teal">{t("company")}</Badge>
          ) : (
            <Badge tone="slate">{orgName(s.scope)}</Badge>
          ),
      },
      {
        key: "by",
        header: t("columns.by"),
        render: (s) => <span className="text-sm text-muted-foreground">{s.ingested_by || "—"}</span>,
      },
      {
        key: "date",
        header: t("columns.date"),
        render: (s) => <span className="text-sm text-muted-foreground">{fmtDate(s.updated_at, locale)}</span>,
      },
      {
        key: "chunks",
        header: t("columns.chunks"),
        align: "right",
        render: (s) =>
          s.chunk_count > 0 ? (
            <button
              type="button"
              onClick={() => void openChunks(s)}
              title={t("columns.browseChunks")}
              className="rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Badge tone="teal">{s.chunk_count}</Badge>
            </button>
          ) : (
            <Badge>{s.chunk_count}</Badge>
          ),
      },
    ],
    [orgName, openChunks, t, locale],
  );

  async function submitIngest(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await ingestKnowledge(ingestScope, files);
      setFiles([]);
      setIngestOpen(false);
      if (isAccepted(res)) {
        // Traitement en arrière-plan : on suit le job plutôt que d'attendre.
        notify(t("ingest.started", { jobId: res.job_id }));
        await refreshJobs();
      } else {
        const parts = [
          t("stats.processed", { count: res.processed }),
          t("stats.chunks", { count: res.chunks }),
        ];
        if (res.skipped_unchanged) parts.push(t("stats.unchanged", { count: res.skipped_unchanged }));
        if (res.rejected.length) parts.push(t("stats.rejected", { count: res.rejected.length }));
        notify(t("ingest.done", { summary: parts.join(", ") }));
        if (res.rejected.length) notify(t("ingest.rejectedList", { list: res.rejected.join(", ") }), "error");
        await refresh();
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("ingest.error");
      setError(msg);
      notify(msg, "error");
    } finally {
      setBusy(false);
    }
  }

  function openEdit(s: KnowledgeSource): void {
    setEditing(s);
    setEditTitle(s.title || "");
    setEditScope(apiScope(s.scope));
    setEditError(null);
  }

  async function submitEdit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!editing) return;
    const changes: { title?: string; scope?: string } = {};
    const trimmed = editTitle.trim();
    if (trimmed && trimmed !== editing.title) changes.title = trimmed;
    if (editScope !== apiScope(editing.scope)) changes.scope = editScope;
    if (!changes.title && !changes.scope) {
      setEditing(null);
      return;
    }
    setEditBusy(true);
    setEditError(null);
    try {
      await editKnowledgeSource(apiScope(editing.scope), editing.source, changes);
      notify(t("edit.updated", { name: trimmed || editing.source }));
      setEditing(null);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("edit.error");
      setEditError(msg);
      notify(msg, "error");
    } finally {
      setEditBusy(false);
    }
  }

  const openView = useCallback(
    async (s: KnowledgeSource) => {
      setViewing(s);
      setDetail(null);
      setDetailError(null);
      try {
        setDetail(await getKnowledgeSourceDetail(apiScope(s.scope), s.source));
      } catch (err) {
        setDetailError(err instanceof ApiError ? err.message : t("errors.load"));
      }
    },
    [t],
  );

  const chunkTotal = chunkDetail?.chunks.length ?? 0;
  const stepChunk = useCallback(
    (delta: number) => setChunkIdx((i) => Math.min(Math.max(i + delta, 0), Math.max(chunkTotal - 1, 0))),
    [chunkTotal],
  );

  // Flèches gauche/droite pour naviguer dans les chunks quand le modal est ouvert.
  useEffect(() => {
    if (chunkOf === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") stepChunk(-1);
      else if (e.key === "ArrowRight") stepChunk(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chunkOf, stepChunk]);

  const remove = useCallback(
    async (s: KnowledgeSource) => {
      try {
        await deleteKnowledgeSource(apiScope(s.scope), s.source);
        notify(t("delete.toast", { name: s.title || s.source }));
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : t("errors.delete"), "error");
      }
    },
    [notify, refresh, t],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          canIngest ? (
            <Button
              onClick={() => {
                setError(null);
                setFiles([]);
                setIngestScope(GLOBAL);
                setIngestOpen(true);
              }}
            >
              <MdUploadFile className="size-4" />
              {t("actions.ingest")}
            </Button>
          ) : undefined
        }
      />

      {jobs.length > 0 && (
        <Card
          title={t("jobs.title")}
          actions={
            activeJobs > 0 ? (
              <span className="text-xs text-muted-foreground">{t("jobs.active", { count: activeJobs })}</span>
            ) : undefined
          }
        >
          <ul className="divide-y divide-border">
            {jobs.slice(0, 8).map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                {j.scope === GLOBAL_SCOPE ? (
                  <Badge tone="teal">{t("company")}</Badge>
                ) : (
                  <Badge tone="slate">{orgName(j.scope)}</Badge>
                )}
                <span className="text-muted-foreground">{t("stats.files", { count: j.files })}</span>
                {jobStatusBadge(j.status, t)}
                {j.status === "succeeded" && (
                  <span className="text-muted-foreground">
                    {t("stats.processed", { count: j.processed })}, {t("stats.chunks", { count: j.chunks })}
                    {j.skipped_unchanged ? `, ${t("stats.unchanged", { count: j.skipped_unchanged })}` : ""}
                  </span>
                )}
                {j.status === "failed" && j.error && (
                  <span className="text-destructive">{j.error}</span>
                )}
                {j.rejected.length > 0 && (
                  <span className="text-destructive">{t("stats.rejected", { count: j.rejected.length })}</span>
                )}
                <span className="ml-auto text-xs text-muted-foreground">{fmtDate(j.created_at, locale)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <DataTable
        title={t("table.title")}
        columns={columns}
        rows={rows}
        getRowId={(s) => `${s.scope}:${s.source}`}
        searchText={(s) => `${s.title} ${s.source} ${s.ingested_by ?? ""}`}
        error={loadError}
        emptyLabel={t("table.empty")}
        actions={(s) => (
          <div className="flex items-center justify-end gap-1">
            <IconButton label={t("actions.show")} variant="ghost" icon={<MdVisibility />} onClick={() => void openView(s)} />
            {canUpdate && (
              <IconButton label={t("actions.edit")} variant="secondary" icon={<MdEdit />} onClick={() => openEdit(s)} />
            )}
            {canDelete && (
              <IconButton label={t("actions.delete")} variant="danger" icon={<MdDeleteOutline />} onClick={() => setToDelete(s)} />
            )}
          </div>
        )}
        headerAction={
          <Select
            ariaLabel={t("table.filterAria")}
            value={scopeFilter}
            onValueChange={setScopeFilter}
            options={filterOptions}
          />
        }
      />

      {/* --- Ingestion --- */}
      <Drawer
        open={ingestOpen}
        onOpenChange={setIngestOpen}
        title={t("ingest.title")}
        description={t("ingest.subtitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setIngestOpen(false)}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="ingest-form" disabled={busy || files.length === 0}>
              {busy
                ? t("ingest.submitting")
                : files.length > 0
                  ? t("ingest.submit", { count: files.length })
                  : t("ingest.submitZero")}
            </Button>
          </>
        }
      >
        <form id="ingest-form" onSubmit={submitIngest} className="space-y-4">
          <Field label={t("ingest.scopeLabel")} htmlFor="ingest-scope">
            <Select
              ariaLabel={t("ingest.scopeAria")}
              value={ingestScope}
              onValueChange={setIngestScope}
              options={scopeOptions}
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              {t("ingest.scopeHelpPrefix")}
              <strong className="text-foreground">{t("ingest.scopeHelpCompany")}</strong>
              {t("ingest.scopeHelpSuffix", { target: scopeHint(ingestScope) })}
            </p>
          </Field>
          <Field label={t("ingest.filesLabel")} htmlFor="ingest-files">
            <input
              id="ingest-files"
              type="file"
              multiple
              accept=".md,.txt,.pdf,text/markdown,text/plain,application/pdf"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              className="w-full rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none file:mr-3 file:rounded file:border-0 file:bg-primary file:px-3 file:py-1 file:text-sm file:font-semibold file:text-primary-foreground hover:file:bg-primary/90 focus:border-ring focus:ring-1 focus:ring-ring"
            />
          </Field>
          {files.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {files.map((f) => (
                <li key={f.name} className="font-mono">
                  {f.name} <span className="text-muted-foreground/70">{t("ingest.fileSize", { kb: Math.ceil(f.size / 1024) })}</span>
                </li>
              ))}
            </ul>
          )}
          <ErrorText message={error} />
        </form>
      </Drawer>

      {/* --- Édition (titre + déplacement de portée) --- */}
      <Drawer
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
        title={t("edit.title")}
        description={editing ? editing.source : ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="edit-form" disabled={editBusy}>
              {editBusy ? t("edit.submitting") : t("actions.save", { ns: "common" })}
            </Button>
          </>
        }
      >
        <form id="edit-form" onSubmit={submitEdit} className="space-y-4">
          <Field label={t("edit.titleLabel")} htmlFor="edit-title">
            <Input id="edit-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </Field>
          <Field label={t("edit.scopeLabel")} htmlFor="edit-scope">
            <Select
              ariaLabel={t("edit.scopeAria")}
              value={editScope}
              onValueChange={setEditScope}
              options={scopeOptions}
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              {t("edit.scopeHelp")}
            </p>
          </Field>
          <ErrorText message={editError} />
        </form>
      </Drawer>

      {/* --- Affichage (métadonnées + chunks) --- */}
      <Drawer
        open={viewing !== null}
        onOpenChange={(o) => {
          if (!o) {
            setViewing(null);
            setDetail(null);
          }
        }}
        title={viewing ? viewing.title || viewing.source : t("view.fallbackTitle")}
        description={viewing ? viewing.source : ""}
      >
        {detailError && <ErrorText message={detailError} />}
        {!detail && !detailError && <p className="text-sm text-muted-foreground">{t("actions.loading", { ns: "common" })}</p>}
        {detail && (
          <div className="space-y-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">{t("view.scope")}</dt>
              <dd className="text-foreground">
                {detail.scope === GLOBAL_SCOPE ? t("company") : orgName(detail.scope)}
              </dd>
              <dt className="text-muted-foreground">{t("view.chunks")}</dt>
              <dd className="text-foreground">{detail.chunk_count}</dd>
              <dt className="text-muted-foreground">{t("view.by")}</dt>
              <dd className="text-foreground">{detail.ingested_by || "—"}</dd>
              <dt className="text-muted-foreground">{t("view.createdAt")}</dt>
              <dd className="text-foreground">{fmtDate(detail.created_at, locale)}</dd>
              <dt className="text-muted-foreground">{t("view.updatedAt")}</dt>
              <dd className="text-foreground">{fmtDate(detail.updated_at, locale)}</dd>
              <dt className="text-muted-foreground">{t("view.hash")}</dt>
              <dd className="font-mono text-xs text-muted-foreground">{detail.content_hash.slice(0, 16)}…</dd>
            </dl>
            {detail.chunk_count > 0 && (
              <Button variant="secondary" onClick={() => viewing && void openChunks(viewing)}>
                {t("view.browse", { count: detail.chunk_count })}
              </Button>
            )}
          </div>
        )}
      </Drawer>

      {/* --- Navigation dans les chunks --- */}
      <Modal
        open={chunkOf !== null}
        onOpenChange={(o) => {
          if (!o) {
            setChunkOf(null);
            setChunkDetail(null);
          }
        }}
        title={chunkOf ? chunkOf.title || chunkOf.source : t("chunks.fallbackTitle")}
        description={chunkOf ? chunkOf.source : ""}
        footer={
          chunkTotal > 0 ? (
            <>
              <Button variant="secondary" onClick={() => stepChunk(-1)} disabled={chunkIdx === 0}>
                <MdChevronLeft className="size-4" />
                {t("chunks.prev")}
              </Button>
              <span className="text-sm text-muted-foreground">
                {t("chunks.position", { current: chunkIdx + 1, total: chunkTotal })}
              </span>
              <Button
                variant="secondary"
                onClick={() => stepChunk(1)}
                disabled={chunkIdx >= chunkTotal - 1}
              >
                {t("chunks.next")}
                <MdChevronRight className="size-4" />
              </Button>
            </>
          ) : null
        }
      >
        {chunkError && <ErrorText message={chunkError} />}
        {!chunkDetail && !chunkError && <p className="text-sm text-muted-foreground">{t("actions.loading", { ns: "common" })}</p>}
        {chunkDetail && chunkDetail.chunks[chunkIdx] && (
          <div className="rounded border border-border bg-surface p-4">
            <div className="mb-2 text-xs font-medium text-muted-foreground">
              {t("chunks.label", { index: chunkDetail.chunks[chunkIdx].index })}
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {chunkDetail.chunks[chunkIdx].text}
            </p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
        title={t("delete.title")}
        description={
          toDelete
            ? t("delete.description", {
                name: toDelete.title || toDelete.source,
                count: toDelete.chunk_count,
                target:
                  toDelete.scope === GLOBAL_SCOPE
                    ? t("delete.targetCompany")
                    : t("delete.targetTeam", { name: orgName(toDelete.scope) }),
              })
            : ""
        }
        confirmLabel={t("actions.delete")}
        destructive
        onConfirm={() => {
          if (toDelete) void remove(toDelete);
          setToDelete(null);
        }}
      />
    </div>
  );
}
