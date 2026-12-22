import { useEffect, useMemo, useState } from "react";
import {
  MdOutlineAdminPanelSettings,
  MdOutlineBusiness,
  MdOutlineMenuBook,
  MdOutlinePeople,
} from "react-icons/md";

import { listAudit, listKnowledgeSources, listOrgs, listRoles, listUsers } from "@/api/client";
import { GLOBAL_SCOPE } from "@/api/types";
import type { AuditEvent, KnowledgeSource, Org, RolesCatalog, User } from "@/api/types";
import { PageHeader } from "@/components/ui";
import { cn } from "@/lib/cn";

type Segment = { label: string; value: number; color: string };

function Donut({ segments, centerValue, centerLabel }: { segments: Segment[]; centerValue: string; centerLabel: string }) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  const r = 54;
  const c = 2 * Math.PI * r;
  const cx = 70;
  const cy = 70;
  let offset = 0;
  return (
    <svg viewBox="0 0 140 140" className="size-36">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth={14} />
      {segments.map((s) => {
        const len = (s.value / total) * c;
        const el = (
          <circle
            key={s.label}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={s.color}
            strokeWidth={14}
            strokeDasharray={`${len} ${c - len}`}
            strokeDashoffset={-offset}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        );
        offset += len;
        return el;
      })}
      <text x={cx} y={cy - 2} textAnchor="middle" className="fill-foreground text-xl font-semibold">
        {centerValue}
      </text>
      <text x={cx} y={cy + 16} textAnchor="middle" className="fill-muted-foreground text-[10px]">
        {centerLabel}
      </text>
    </svg>
  );
}

function StatTile({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  icon: typeof MdOutlinePeople;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{value}</div>
    </div>
  );
}

function PanelSection({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
        {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function Dot({ className }: { className?: string }) {
  return <span className={cn("inline-block size-2.5 rounded-full", className)} />;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

const BRAND = "hsl(var(--brand))";
const SLATE = "hsl(var(--muted-foreground))";

export function DashboardPage() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<RolesCatalog | null>(null);
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);

  useEffect(() => {
    void (async () => {
      const [o, u, r, s, a] = await Promise.all([
        listOrgs().catch(() => []),
        listUsers().catch(() => []),
        listRoles().catch(() => null),
        listKnowledgeSources().catch(() => []),
        listAudit(200).catch(() => []),
      ]);
      setOrgs(o);
      setUsers(u);
      setRoles(r);
      setSources(s);
      setAudit(a);
    })();
  }, []);

  const m = useMemo(() => {
    const usersActive = users.filter((x) => x.enabled).length;
    const corpRoles =
      roles?.realms.find((x) => x.realm.includes("corp"))?.roles.length ?? 0;
    const totalChunks = sources.reduce((acc, x) => acc + x.chunk_count, 0);
    const entrepriseChunks = sources
      .filter((x) => x.scope === GLOBAL_SCOPE)
      .reduce((acc, x) => acc + x.chunk_count, 0);
    const entrepriseSources = sources.filter((x) => x.scope === GLOBAL_SCOPE).length;
    return {
      teams: orgs.length,
      users: users.length,
      usersActive,
      usersDisabled: users.length - usersActive,
      corpRoles,
      sources: sources.length,
      entrepriseSources,
      teamSources: sources.length - entrepriseSources,
      totalChunks,
      entrepriseChunks,
      teamChunks: totalChunks - entrepriseChunks,
      auditCount: audit.length,
    };
  }, [orgs, users, roles, sources, audit]);

  const activePct = m.users ? Math.round((m.usersActive / m.users) * 100) : 0;
  const recent = audit.slice(0, 7);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tableau de bord"
        subtitle="Vue d'ensemble de la plateforme : teams, utilisateurs, rôles, connaissances et audit."
      />

      <div className="flex flex-col gap-6 xl:flex-row">
        {/* Colonne principale */}
        <div className="min-w-0 flex-1 space-y-6">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatTile label="Teams" value={m.teams} icon={MdOutlineBusiness} />
            <StatTile label="Utilisateurs" value={m.users} icon={MdOutlinePeople} />
            <StatTile label="Rôles corp" value={m.corpRoles} icon={MdOutlineAdminPanelSettings} />
            <StatTile label="Sources" value={m.sources} icon={MdOutlineMenuBook} />
          </div>

          <section className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-5 py-3.5">
              <h2 className="text-sm font-semibold">Activité récente</h2>
              <span className="text-xs text-muted-foreground">{m.auditCount} évènements</span>
            </div>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="h-10 px-5 font-medium">Horodatage</th>
                    <th className="h-10 px-5 font-medium">Action</th>
                    <th className="h-10 px-5 font-medium">Cible</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-5 py-10 text-center text-sm text-muted-foreground">
                        Aucun évènement.
                      </td>
                    </tr>
                  ) : (
                    recent.map((e) => (
                      <tr key={e.id} className="border-b transition-colors last:border-0 hover:bg-muted/50">
                        <td className="whitespace-nowrap px-5 py-3 text-xs text-muted-foreground">
                          {fmtDate(e.created_at)}
                        </td>
                        <td className="px-5 py-3">
                          <span className="inline-flex items-center rounded-md border border-transparent bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                            {e.action}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-muted-foreground">{e.target}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Panneau de droite */}
        <aside className="w-full shrink-0 space-y-6 xl:w-80">
          <PanelSection title="Base de connaissances" aside="Total">
            <div className="flex flex-col items-center">
              <Donut
                segments={[
                  { label: "Entreprise", value: m.entrepriseChunks, color: BRAND },
                  { label: "Teams", value: m.teamChunks, color: SLATE },
                ]}
                centerValue={String(m.totalChunks)}
                centerLabel="chunks"
              />
              <div className="mt-4 grid w-full grid-cols-2 gap-3">
                <div className="rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <Dot className="bg-brand" />
                    <span className="text-xs text-muted-foreground">Entreprise</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">{m.entrepriseSources} sources</div>
                </div>
                <div className="rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <Dot className="bg-muted-foreground" />
                    <span className="text-xs text-muted-foreground">Teams</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">{m.teamSources} sources</div>
                </div>
              </div>
            </div>
          </PanelSection>

          <PanelSection title="Utilisateurs" aside={`${activePct}% actifs`}>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="bg-success" style={{ width: `${activePct}%` }} />
              <div className="bg-destructive" style={{ width: `${100 - activePct}%` }} />
            </div>
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Dot className="bg-success" />
                  Actifs
                </span>
                <span className="font-medium tabular-nums">{m.usersActive}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Dot className="bg-destructive" />
                  Désactivés
                </span>
                <span className="font-medium tabular-nums">{m.usersDisabled}</span>
              </div>
            </div>
          </PanelSection>

          <PanelSection title="Vue d'ensemble" aside="Plateforme">
            <div className="grid grid-cols-2 gap-x-4 gap-y-4">
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.totalChunks}</div>
                <div className="text-xs text-muted-foreground">Chunks indexés</div>
              </div>
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.auditCount}</div>
                <div className="text-xs text-muted-foreground">Évènements d'audit</div>
              </div>
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.corpRoles}</div>
                <div className="text-xs text-muted-foreground">Rôles corp</div>
              </div>
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.teams}</div>
                <div className="text-xs text-muted-foreground">Teams actives</div>
              </div>
            </div>
          </PanelSection>
        </aside>
      </div>
    </div>
  );
}
