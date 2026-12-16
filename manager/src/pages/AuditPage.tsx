import { useEffect, useState } from "react";

import { ApiError, listAudit } from "@/api/client";
import type { AuditEvent } from "@/api/types";
import { Column, DataTable } from "@/components/DataTable";
import { useToast } from "@/components/radix/Toast";
import { Badge, PageHeader } from "@/components/ui";

const columns: Column<AuditEvent>[] = [
  {
    key: "created_at",
    header: "Horodatage",
    render: (e) => <span className="whitespace-nowrap text-xs text-muted">{e.created_at}</span>,
  },
  { key: "action", header: "Action", render: (e) => <Badge>{e.action}</Badge> },
  { key: "actor", header: "Acteur", render: (e) => <span className="font-mono text-xs text-muted">{e.actor_sub}</span> },
  { key: "target", header: "Cible", render: (e) => <span className="font-mono text-xs text-muted">{e.target}</span> },
];

export function AuditPage() {
  const { notify } = useToast();
  const [events, setEvents] = useState<AuditEvent[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        setEvents(await listAudit(200));
      } catch (err) {
        notify(err instanceof ApiError ? err.message : "Chargement impossible.", "error");
      }
    })();
  }, [notify]);

  return (
    <div className="space-y-6">
      <PageHeader title="Audit" subtitle="Journal append-only des actions de gestion." />

      <DataTable
        title="Évènements"
        columns={columns}
        rows={events}
        getRowId={(e) => e.id}
        searchText={(e) => `${e.action} ${e.actor_sub} ${e.target}`}
        searchPlaceholder="Filtrer (action, acteur, cible)…"
        emptyLabel="Aucun évènement."
      />
    </div>
  );
}
