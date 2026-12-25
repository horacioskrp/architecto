import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { ApiError, listAudit } from "@/api/client";
import type { AuditEvent } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { Badge, PageHeader } from "@/components/ui";

export function AuditPage() {
  const { t } = useTranslation("audit");
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const columns: Column<AuditEvent>[] = useMemo(
    () => [
      {
        key: "created_at",
        header: t("columns.timestamp"),
        render: (e) => (
          <span className="whitespace-nowrap text-xs text-muted-foreground">{e.created_at}</span>
        ),
      },
      { key: "action", header: t("columns.action"), render: (e) => <Badge>{e.action}</Badge> },
      {
        key: "actor",
        header: t("columns.actor"),
        render: (e) => <span className="font-mono text-xs text-muted-foreground">{e.actor_sub}</span>,
      },
      {
        key: "target",
        header: t("columns.target"),
        render: (e) => <span className="font-mono text-xs text-muted-foreground">{e.target}</span>,
      },
    ],
    [t],
  );

  useEffect(() => {
    void (async () => {
      try {
        setEvents(await listAudit(200));
      } catch (err) {
        setLoadError(err instanceof ApiError ? err.message : t("loadError"));
      }
    })();
  }, [t]);

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <DataTable
        title={t("table.title")}
        columns={columns}
        rows={events}
        getRowId={(e) => e.id}
        searchText={(e) => `${e.action} ${e.actor_sub} ${e.target}`}
        searchPlaceholder={t("table.searchPlaceholder")}
        error={loadError}
        emptyLabel={t("table.empty")}
      />
    </div>
  );
}
