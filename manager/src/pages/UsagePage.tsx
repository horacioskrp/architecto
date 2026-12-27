import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MdOutlineBolt, MdOutlineBusiness, MdOutlinePeople, MdOutlineTune } from "react-icons/md";

import {
  ApiError,
  getMembersUsage,
  getTeamsUsage,
  listOrgs,
  listUsers,
  setQuota,
} from "@/api/client";
import type { Org, QuotaSubjectType, SubjectUsage, User } from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { Bar, QuotaGauge, StatTile, fmtInt } from "@/components/charts";
import { DataTable, type Column } from "@/components/DataTable";
import { Modal } from "@/components/radix/Modal";
import { Switch } from "@/components/radix/Switch";
import { useToast } from "@/components/radix/Toast";
import { Button, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";
import { localeTag } from "@/i18n";
import { cn } from "@/lib/cn";

// Ligne de tableau : un sujet (membre ou team) + sa conso du mois + son quota.
type Row = {
  id: string; // user_sub (membre) ou org_id (team)
  name: string;
  secondary: string | null; // email (membre) ou slug (team)
  total: number;
  calls: number;
  limit: number | null;
};

function initials(label: string): string {
  const parts = label.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Avatar à initiales (rappel du style des listes). */
function Avatar({ label }: { label: string }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
      {initials(label)}
    </span>
  );
}

/** Onglets « pilule » (même style que le Dashboard). */
function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="inline-flex rounded-md border bg-background p-0.5">
      {tabs.map((tb) => (
        <button
          key={tb.id}
          type="button"
          onClick={() => onChange(tb.id)}
          className={cn(
            "rounded px-3 py-1.5 text-sm font-medium transition-colors",
            active === tb.id ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {tb.label}
        </button>
      ))}
    </div>
  );
}

/** Modal « Gérer le quota » : switch illimité + champ plafond. */
function QuotaDialog({
  open,
  subjectType,
  subjectId,
  name,
  used,
  currentLimit,
  onClose,
  onSaved,
}: {
  open: boolean;
  subjectType: QuotaSubjectType;
  subjectId: string;
  name: string;
  used: number;
  currentLimit: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation("usage");
  const locale = localeTag(i18n.language);
  const { notify } = useToast();
  const [limited, setLimited] = useState(currentLimit !== null);
  const [value, setValue] = useState(currentLimit !== null ? String(currentLimit) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Réinitialise à chaque ouverture / changement de sujet.
  useEffect(() => {
    setLimited(currentLimit !== null);
    setValue(currentLimit !== null ? String(currentLimit) : "");
    setError(null);
  }, [open, subjectId, currentLimit]);

  const title = t(subjectType === "user" ? "quota.editMember" : "quota.editTeam", { name });

  const save = async () => {
    let limit: number | null = null;
    if (limited) {
      const n = Number(value);
      if (!value.trim() || !Number.isInteger(n) || n < 1) {
        setError(t("quota.invalid"));
        return;
      }
      limit = n;
    }
    setSaving(true);
    setError(null);
    try {
      await setQuota(subjectType, subjectId, limit);
      notify(limit === null ? t("quota.savedCleared") : t("quota.savedSet"), "success");
      onSaved();
      onClose();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : t("quota.saveError");
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={t("quota.currentUsage", { used: fmtInt(used, locale) })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t("quota.cancel")}
          </Button>
          <Button onClick={save} disabled={saving}>
            {t("quota.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex items-start justify-between gap-4">
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">{t("quota.limitSwitch")}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{t("quota.limitHint")}</span>
          </span>
          <Switch checked={limited} onCheckedChange={setLimited} ariaLabel={t("quota.limitSwitch")} />
        </label>

        <Field label={t("quota.limitField")} htmlFor="quota-limit">
          <Input
            id="quota-limit"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={value}
            disabled={!limited}
            placeholder={t("quota.limitPlaceholder")}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <ErrorText message={error} />
      </div>
    </Modal>
  );
}

export function UsagePage() {
  const { t, i18n } = useTranslation("usage");
  const locale = localeTag(i18n.language);
  const { can } = usePermissions();
  const canManage = can("usage:manage");

  const [members, setMembers] = useState<SubjectUsage[]>([]);
  const [teams, setTeams] = useState<SubjectUsage[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"members" | "teams">("members");
  const [editing, setEditing] = useState<{ type: QuotaSubjectType; row: Row } | null>(null);

  const loadUsage = async () => {
    const [m, tm] = await Promise.all([
      getMembersUsage().then((d) => d.members),
      getTeamsUsage().then((d) => d.teams),
    ]);
    setMembers(m);
    setTeams(tm);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      getMembersUsage().then((d) => d.members),
      getTeamsUsage().then((d) => d.teams),
      listUsers().catch(() => [] as User[]),
      listOrgs().catch(() => [] as Org[]),
    ])
      .then(([m, tm, u, o]) => {
        if (!active) return;
        setMembers(m);
        setTeams(tm);
        setUsers(u);
        setOrgs(o);
      })
      .catch((e) => active && setError(e instanceof ApiError ? e.message : t("loadError")))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [t]);

  // Fusion annuaire × usage : on montre TOUS les membres / teams (même à zéro),
  // plus les sujets d'usage orphelins (sub ou org_id sans entrée d'annuaire).
  const memberRows = useMemo<Row[]>(() => {
    const byId = new Map(members.map((m) => [m.subject_id, m]));
    const rows: Row[] = users.map((u) => {
      const usage = byId.get(u.id);
      return {
        id: u.id,
        name: u.username,
        secondary: u.email,
        total: usage?.total_tokens ?? 0,
        calls: usage?.calls ?? 0,
        limit: usage?.limit_tokens ?? null,
      };
    });
    const known = new Set(users.map((u) => u.id));
    for (const m of members) {
      if (known.has(m.subject_id)) continue;
      rows.push({
        id: m.subject_id,
        name: m.subject_id,
        secondary: t("table.unknownMember"),
        total: m.total_tokens,
        calls: m.calls,
        limit: m.limit_tokens,
      });
    }
    return rows.sort((a, b) => b.total - a.total);
  }, [members, users, t]);

  const teamRows = useMemo<Row[]>(() => {
    const byId = new Map(teams.map((tm) => [tm.subject_id, tm]));
    const rows: Row[] = orgs.map((o) => {
      const usage = byId.get(o.slug);
      return {
        id: o.slug,
        name: o.name,
        secondary: o.slug,
        total: usage?.total_tokens ?? 0,
        calls: usage?.calls ?? 0,
        limit: usage?.limit_tokens ?? null,
      };
    });
    const known = new Set(orgs.map((o) => o.slug));
    for (const tm of teams) {
      if (known.has(tm.subject_id)) continue;
      rows.push({
        id: tm.subject_id,
        name: tm.subject_id,
        secondary: t("table.unknownTeam"),
        total: tm.total_tokens,
        calls: tm.calls,
        limit: tm.limit_tokens,
      });
    }
    return rows.sort((a, b) => b.total - a.total);
  }, [teams, orgs, t]);

  // KPIs : conso globale du mois (somme des membres), sujets actifs.
  const kpis = useMemo(() => {
    const totalTokens = members.reduce((a, m) => a + m.total_tokens, 0);
    const calls = members.reduce((a, m) => a + m.calls, 0);
    return {
      totalTokens,
      calls,
      activeMembers: members.filter((m) => m.total_tokens > 0).length,
      activeTeams: teams.filter((tm) => tm.total_tokens > 0).length,
    };
  }, [members, teams]);

  const rows = tab === "members" ? memberRows : teamRows;
  const topRows = useMemo(() => rows.filter((r) => r.total > 0).slice(0, 8), [rows]);
  const maxTotal = Math.max(1, ...topRows.map((r) => r.total));

  const openEdit = (row: Row) =>
    setEditing({ type: tab === "members" ? "user" : "team", row });

  const columns: Column<Row>[] = [
    {
      key: "subject",
      header: t(tab === "members" ? "table.member" : "table.team"),
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <Avatar label={r.name} />
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{r.name}</div>
            {r.secondary && <div className="truncate text-xs text-muted-foreground">{r.secondary}</div>}
          </div>
        </div>
      ),
    },
    {
      key: "tokens",
      header: t("table.tokens"),
      align: "right",
      render: (r) => <span className="tabular-nums">{fmtInt(r.total, locale)}</span>,
    },
    {
      key: "calls",
      header: t("table.calls"),
      align: "right",
      render: (r) => <span className="tabular-nums text-muted-foreground">{fmtInt(r.calls, locale)}</span>,
    },
    {
      key: "quota",
      header: t("table.quota"),
      render: (r) => (
        <QuotaGauge used={r.total} limit={r.limit} locale={locale} unlimitedLabel={t("quota.unlimited")} />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatTile label={t("kpis.totalTokens")} value={fmtInt(kpis.totalTokens, locale)} icon={MdOutlineBolt} />
        <StatTile label={t("kpis.calls")} value={fmtInt(kpis.calls, locale)} icon={MdOutlineBolt} />
        <StatTile label={t("kpis.members")} value={kpis.activeMembers} icon={MdOutlinePeople} />
        <StatTile label={t("kpis.teams")} value={kpis.activeTeams} icon={MdOutlineBusiness} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          tabs={[
            { id: "members", label: t("tabs.members") },
            { id: "teams", label: t("tabs.teams") },
          ]}
          active={tab}
          onChange={(id) => setTab(id as "members" | "teams")}
        />
        <span className="text-xs text-muted-foreground">{t("period")}</span>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {t("actions.loading", { ns: "common" })}
        </div>
      ) : error ? (
        <ErrorText message={error} />
      ) : (
        <>
          {topRows.length > 0 && (
            <section className="rounded-lg border bg-card p-5">
              <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("charts.top")}
              </h3>
              <div className="space-y-2">
                {topRows.map((r) => (
                  <Bar
                    key={r.id}
                    label={r.name}
                    value={r.total}
                    max={maxTotal}
                    right={fmtInt(r.total, locale)}
                  />
                ))}
              </div>
            </section>
          )}

          <DataTable
            columns={columns}
            rows={rows}
            getRowId={(r) => r.id}
            searchText={(r) => `${r.name} ${r.secondary ?? ""}`}
            searchPlaceholder={t(tab === "members" ? "table.searchMember" : "table.searchTeam")}
            emptyLabel={t(tab === "members" ? "table.membersEmpty" : "table.teamsEmpty")}
            onRowClick={canManage ? openEdit : undefined}
            actions={
              canManage
                ? (r) => (
                    <IconButton
                      label={t("quota.manage")}
                      icon={<MdOutlineTune className="size-4" />}
                      onClick={() => openEdit(r)}
                    />
                  )
                : undefined
            }
            actionsHeader={t("quota.manage")}
          />
        </>
      )}

      {editing && (
        <QuotaDialog
          open
          subjectType={editing.type}
          subjectId={editing.row.id}
          name={editing.row.name}
          used={editing.row.total}
          currentLimit={editing.row.limit}
          onClose={() => setEditing(null)}
          onSaved={loadUsage}
        />
      )}
    </div>
  );
}
