import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  MdOutlineAdminPanelSettings,
  MdOutlineBolt,
  MdOutlineBusiness,
  MdOutlineMenuBook,
  MdOutlinePeople,
} from "react-icons/md";

import {
  ApiError,
  getPlatformUsage,
  listAudit,
  listKnowledgeSources,
  listOrgs,
  listRoles,
  listUsers,
} from "@/api/client";
import { GLOBAL_SCOPE } from "@/api/types";
import type {
  AuditEvent,
  KnowledgeSource,
  Org,
  PlatformUsage,
  RolesCatalog,
  UsagePeriod,
  User,
} from "@/api/types";
import { ErrorText, PageHeader } from "@/components/ui";
import { localeTag } from "@/i18n";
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

function fmtDate(iso: string, locale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

const BRAND = "hsl(var(--brand))";
const SLATE = "hsl(var(--muted-foreground))";

const USAGE_PERIODS: UsagePeriod[] = ["day", "week", "month"];

function fmtInt(n: number, locale: string): string {
  return n.toLocaleString(locale);
}

/** Clé de bucket temporel → libellé court selon la granularité. */
function fmtBucket(key: string, granularity: "hour" | "day", locale: string): string {
  if (granularity === "hour") return `${key.slice(11, 13)} h`;
  const d = new Date(`${key}T00:00:00`);
  return Number.isNaN(d.getTime()) ? key : d.toLocaleDateString(locale, { day: "2-digit", month: "short" });
}

/** Mini-barre horizontale (proportion d'une valeur par rapport au max). */
function Bar({ value, max, label, right }: { value: number; max: number; label: string; right: string }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-24 shrink-0 truncate text-muted-foreground" title={label}>
        {label}
      </span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-16 shrink-0 text-right font-medium tabular-nums">{right}</span>
    </div>
  );
}

/** Section Consommation de tokens : KPI + série temporelle + top consommateurs + modèles. */
function UsageStats({ users }: { users: User[] }) {
  const { t, i18n } = useTranslation("dashboard");
  const locale = localeTag(i18n.language);
  const [period, setPeriod] = useState<UsagePeriod>("week");
  const [data, setData] = useState<PlatformUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getPlatformUsage(period)
      .then((d) => active && setData(d))
      .catch((e) => active && setError(e instanceof ApiError ? e.message : t("usage.loadError")))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [period, t]);

  const nameOf = useMemo(() => {
    const map = new Map(users.map((u) => [u.id, u.username]));
    return (sub: string) => map.get(sub) ?? sub;
  }, [users]);

  const empty = !!data && data.calls === 0;
  const maxTime = Math.max(1, ...(data?.by_time.map((b) => b.total_tokens) ?? [0]));
  const maxUser = Math.max(1, ...(data?.top_users.map((b) => b.total_tokens) ?? [0]));

  return (
    <section className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <MdOutlineBolt className="size-4 text-brand" />
          {t("usage.title")}
        </h2>
        <div className="inline-flex rounded-md border bg-background p-0.5">
          {USAGE_PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={cn(
                "rounded px-3 py-1 text-xs font-medium transition-colors",
                period === p
                  ? "bg-brand text-brand-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`usage.periods.${p}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="p-5">
        {loading && !data ? (
          <div className="py-10 text-center text-sm text-muted-foreground">{t("actions.loading", { ns: "common" })}</div>
        ) : error ? (
          <ErrorText message={error} />
        ) : empty ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            {t("usage.empty")}
          </div>
        ) : data ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-lg border bg-background p-4">
                <div className="text-xs font-medium text-muted-foreground">{t("usage.totalTokens")}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtInt(data.total_tokens, locale)}</div>
              </div>
              <div className="rounded-lg border bg-background p-4">
                <div className="text-xs font-medium text-muted-foreground">{t("usage.calls")}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtInt(data.calls, locale)}</div>
              </div>
              <div className="rounded-lg border bg-background p-4">
                <div className="text-xs font-medium text-muted-foreground">{t("usage.promptTokens")}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtInt(data.prompt_tokens, locale)}</div>
              </div>
              <div className="rounded-lg border bg-background p-4">
                <div className="text-xs font-medium text-muted-foreground">{t("usage.completionTokens")}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtInt(data.completion_tokens, locale)}</div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {data.granularity === "hour" ? t("usage.byHour") : t("usage.byDay")}
                </h3>
                <div className="space-y-2">
                  {data.by_time.map((b) => (
                    <Bar
                      key={b.key}
                      label={fmtBucket(b.key, data.granularity, locale)}
                      value={b.total_tokens}
                      max={maxTime}
                      right={fmtInt(b.total_tokens, locale)}
                    />
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("usage.topUsers")}
                </h3>
                <div className="space-y-2">
                  {data.top_users.map((u) => (
                    <Bar
                      key={u.user_id}
                      label={nameOf(u.user_id)}
                      value={u.total_tokens}
                      max={maxUser}
                      right={fmtInt(u.total_tokens, locale)}
                    />
                  ))}
                </div>
              </div>
            </div>

            {data.by_model.length > 0 && (
              <div>
                <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("usage.byModel")}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {data.by_model.map((b) => (
                    <span
                      key={b.key}
                      className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-xs"
                    >
                      <span className="font-mono text-foreground">{b.key}</span>
                      <span className="font-semibold tabular-nums text-muted-foreground">
                        {t("usage.modelCalls", { tokens: fmtInt(b.total_tokens, locale), count: b.calls })}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function DashboardPage() {
  const { t, i18n } = useTranslation("dashboard");
  const locale = localeTag(i18n.language);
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
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <div className="flex flex-col gap-6 xl:flex-row">
        {/* Colonne principale */}
        <div className="min-w-0 flex-1 space-y-6">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatTile label={t("stats.teams")} value={m.teams} icon={MdOutlineBusiness} />
            <StatTile label={t("stats.users")} value={m.users} icon={MdOutlinePeople} />
            <StatTile label={t("stats.corpRoles")} value={m.corpRoles} icon={MdOutlineAdminPanelSettings} />
            <StatTile label={t("stats.sources")} value={m.sources} icon={MdOutlineMenuBook} />
          </div>

          <UsageStats users={users} />

          <section className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-5 py-3.5">
              <h2 className="text-sm font-semibold">{t("recent.title")}</h2>
              <span className="text-xs text-muted-foreground">{t("recent.count", { count: m.auditCount })}</span>
            </div>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="h-10 px-5 font-medium">{t("recent.timestamp")}</th>
                    <th className="h-10 px-5 font-medium">{t("recent.action")}</th>
                    <th className="h-10 px-5 font-medium">{t("recent.target")}</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-5 py-10 text-center text-sm text-muted-foreground">
                        {t("recent.empty")}
                      </td>
                    </tr>
                  ) : (
                    recent.map((e) => (
                      <tr key={e.id} className="border-b transition-colors last:border-0 hover:bg-muted/50">
                        <td className="whitespace-nowrap px-5 py-3 text-xs text-muted-foreground">
                          {fmtDate(e.created_at, locale)}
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
          <PanelSection title={t("knowledge.title")} aside={t("knowledge.aside")}>
            <div className="flex flex-col items-center">
              <Donut
                segments={[
                  { label: t("knowledge.enterprise"), value: m.entrepriseChunks, color: BRAND },
                  { label: t("knowledge.teams"), value: m.teamChunks, color: SLATE },
                ]}
                centerValue={String(m.totalChunks)}
                centerLabel={t("knowledge.chunks")}
              />
              <div className="mt-4 grid w-full grid-cols-2 gap-3">
                <div className="rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <Dot className="bg-brand" />
                    <span className="text-xs text-muted-foreground">{t("knowledge.enterprise")}</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">{t("knowledge.sources", { count: m.entrepriseSources })}</div>
                </div>
                <div className="rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <Dot className="bg-muted-foreground" />
                    <span className="text-xs text-muted-foreground">{t("knowledge.teams")}</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">{t("knowledge.sources", { count: m.teamSources })}</div>
                </div>
              </div>
            </div>
          </PanelSection>

          <PanelSection title={t("usersPanel.title")} aside={t("usersPanel.activePct", { pct: activePct })}>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="bg-success" style={{ width: `${activePct}%` }} />
              <div className="bg-destructive" style={{ width: `${100 - activePct}%` }} />
            </div>
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Dot className="bg-success" />
                  {t("usersPanel.active")}
                </span>
                <span className="font-medium tabular-nums">{m.usersActive}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Dot className="bg-destructive" />
                  {t("usersPanel.disabled")}
                </span>
                <span className="font-medium tabular-nums">{m.usersDisabled}</span>
              </div>
            </div>
          </PanelSection>

          <PanelSection title={t("overview.title")} aside={t("overview.aside")}>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4">
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.totalChunks}</div>
                <div className="text-xs text-muted-foreground">{t("overview.indexedChunks")}</div>
              </div>
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.auditCount}</div>
                <div className="text-xs text-muted-foreground">{t("overview.auditEvents")}</div>
              </div>
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.corpRoles}</div>
                <div className="text-xs text-muted-foreground">{t("overview.corpRoles")}</div>
              </div>
              <div>
                <div className="text-lg font-semibold tabular-nums">{m.teams}</div>
                <div className="text-xs text-muted-foreground">{t("overview.activeTeams")}</div>
              </div>
            </div>
          </PanelSection>
        </aside>
      </div>
    </div>
  );
}
