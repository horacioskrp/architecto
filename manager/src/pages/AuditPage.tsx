import { useEffect, useState } from "react";

import { ApiError, listAudit } from "@/api/client";
import type { AuditEvent } from "@/api/types";
import { Badge, Card, EmptyRow, ErrorText } from "@/components/ui";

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
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Audit</h1>
        <p className="text-sm text-slate-500">Journal append-only des actions de gestion.</p>
      </div>

      <Card title={`${events.length} évènement(s)`}>
        <ErrorText message={error} />
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-400">
              <th className="px-3 py-2 font-medium">Horodatage</th>
              <th className="px-3 py-2 font-medium">Action</th>
              <th className="px-3 py-2 font-medium">Acteur</th>
              <th className="px-3 py-2 font-medium">Cible</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {events.length === 0 ? (
              <EmptyRow colSpan={4} label="Aucun évènement." />
            ) : (
              events.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                    {e.created_at}
                  </td>
                  <td className="px-3 py-2">
                    <Badge>{e.action}</Badge>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-600">{e.actor_sub}</td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-600">{e.target}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
