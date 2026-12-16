import { useEffect, useState } from "react";

import { ApiError, listAudit } from "@/api/client";
import type { AuditEvent } from "@/api/types";
import { Badge, Card, EmptyRow, ErrorText, PageHeader, Table, Td, Th } from "@/components/ui";

export function AuditPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setEvents(await listAudit(200));
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Chargement impossible.");
      }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Audit" subtitle="Journal append-only des actions de gestion." />

      <Card title={`${events.length} évènement(s)`}>
        <ErrorText message={error} />
        <Table
          head={
            <>
              <Th>Horodatage</Th>
              <Th>Action</Th>
              <Th>Acteur</Th>
              <Th>Cible</Th>
            </>
          }
        >
          {events.length === 0 ? (
            <EmptyRow colSpan={4} label="Aucun évènement." />
          ) : (
            events.map((e) => (
              <tr key={e.id}>
                <Td className="whitespace-nowrap text-xs text-muted">{e.created_at}</Td>
                <Td>
                  <Badge>{e.action}</Badge>
                </Td>
                <Td className="font-mono text-xs text-muted">{e.actor_sub}</Td>
                <Td className="font-mono text-xs text-muted">{e.target}</Td>
              </tr>
            ))
          )}
        </Table>
      </Card>
    </div>
  );
}
