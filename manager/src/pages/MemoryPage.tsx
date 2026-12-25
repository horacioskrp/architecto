import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MdOutlineLightbulb, MdVisibility } from "react-icons/md";

import { ApiError, listDecisions, listProjects } from "@/api/client";
import type { Decision, MemoryProject } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { Drawer } from "@/components/radix/Drawer";
import { Badge, Button, IconButton, PageHeader } from "@/components/ui";

/** Teinte du badge selon le statut d'une décision (ADR). */
function statusTone(status: string): "slate" | "teal" | "red" {
  const s = status.toLowerCase();
  if (["accepted", "acceptée", "accepte", "adopted", "adoptée"].includes(s)) return "teal";
  if (["rejected", "rejetée", "deprecated", "obsolète", "superseded", "remplacée"].includes(s)) return "red";
  return "slate";
}

function DecisionCard({ d }: { d: Decision }) {
  const { t } = useTranslation("memory");
  return (
    <article className="rounded-lg border bg-card p-4">
      <header className="mb-3 flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">{d.title}</h3>
        <Badge tone={statusTone(d.status)}>{d.status || "—"}</Badge>
      </header>
      <dl className="space-y-3 text-sm">
        {d.context && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("decision.context")}</dt>
            <dd className="mt-1 whitespace-pre-wrap text-foreground">{d.context}</dd>
          </div>
        )}
        {d.decision && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("decision.decision")}</dt>
            <dd className="mt-1 whitespace-pre-wrap text-foreground">{d.decision}</dd>
          </div>
        )}
        {d.consequences && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("decision.consequences")}</dt>
            <dd className="mt-1 whitespace-pre-wrap text-foreground">{d.consequences}</dd>
          </div>
        )}
      </dl>
    </article>
  );
}

export function MemoryPage() {
  const { t } = useTranslation("memory");
  const [projects, setProjects] = useState<MemoryProject[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selected, setSelected] = useState<MemoryProject | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [loadingDecisions, setLoadingDecisions] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setLoadError(null);
      setProjects(await listProjects());
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : t("loadError"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openProject = useCallback(async (p: MemoryProject) => {
    setSelected(p);
    setDecisions([]);
    setDecisionsError(null);
    setLoadingDecisions(true);
    try {
      setDecisions(await listDecisions(p.slug));
    } catch (e) {
      setDecisionsError(e instanceof ApiError ? e.message : t("decisionsError"));
    } finally {
      setLoadingDecisions(false);
    }
  }, [t]);

  const columns: Column<MemoryProject>[] = useMemo(
    () => [
      {
        key: "name",
        header: t("columns.project"),
        render: (p) => (
          <div>
            <div className="font-medium text-foreground">{p.name}</div>
            <div className="font-mono text-xs text-muted-foreground">{p.slug}</div>
          </div>
        ),
      },
      {
        key: "decisions",
        header: t("columns.decisions"),
        render: (p) => <Badge tone="slate">{p.decision_count}</Badge>,
      },
    ],
    [t],
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <DataTable
        title={t("table.title")}
        columns={columns}
        rows={projects}
        getRowId={(p) => p.slug}
        searchText={(p) => `${p.name} ${p.slug}`}
        searchPlaceholder={t("table.searchPlaceholder")}
        error={loadError}
        emptyLabel={t("table.empty")}
        actions={(p) => (
          <div className="flex items-center justify-end gap-1">
            <IconButton
              label={t("actions.viewDecisions")}
              variant="ghost"
              icon={<MdVisibility />}
              onClick={() => void openProject(p)}
            />
          </div>
        )}
      />

      <Drawer
        open={selected !== null}
        onOpenChange={(o) => !o && setSelected(null)}
        title={selected ? selected.name : t("drawer.title")}
        description={
          selected ? t("drawer.subtitle", { count: selected.decision_count }) : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setSelected(null)}>
            {t("actions.close", { ns: "common" })}
          </Button>
        }
      >
        {decisionsError ? (
          <p className="text-sm text-destructive">{decisionsError}</p>
        ) : loadingDecisions ? (
          <p className="text-sm text-muted-foreground">{t("actions.loading", { ns: "common" })}</p>
        ) : decisions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
            <MdOutlineLightbulb className="size-8 opacity-40" />
            {t("drawer.empty")}
          </div>
        ) : (
          <div className="space-y-4">
            {decisions.map((d) => (
              <DecisionCard key={d.id} d={d} />
            ))}
          </div>
        )}
      </Drawer>
    </div>
  );
}
