import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  MdChevronRight,
  MdOutlineBolt,
  MdOutlineDataUsage,
  MdOutlineGroups,
  MdOutlineHome,
  MdOutlineTune,
  MdOutlineWarningAmber,
} from "react-icons/md";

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
import {
  Donut,
  QuotaGauge,
  type Segment,
  ShareBar,
  ShareLegend,
  type ShareSegment,
  StatTile,
  fmtCompact,
  fmtInt,
} from "@/components/charts";
import { DataTable, type Column } from "@/components/DataTable";
import { Modal } from "@/components/radix/Modal";
import { Switch } from "@/components/radix/Switch";
import { useToast } from "@/components/radix/Toast";
import { Button, ErrorText, Field, IconButton, Input } from "@/components/ui";
import { localeTag } from "@/i18n";
import { cn } from "@/lib/cn";

// Code couleur de la ventilation entrée / sortie (lisible clair + sombre).
const DIR_INPUT = "#3b82f6"; // bleu — tokens d'entrée (prompt)
const DIR_OUTPUT = "#8b5cf6"; // violet — tokens de sortie (complétion)

// Palette catégorielle pour le donut de répartition par team (lisible clair + sombre).
const TEAM_PALETTE = ["#6366f1", "#06b6d4", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#ef4444", "#14b8a6"];

// Ligne de tableau : un sujet (membre ou team) + sa conso du mois + son quota.
type Row = {
  id: string; // user_sub (membre) ou org_id (team)
  name: string;
  secondary: string | null; // email (membre) ou slug (team)
  total: number;
  prompt: number; // tokens d'entrée
  completion: number; // tokens de sortie
  calls: number;
  limit: number | null;
  color?: string | null; // couleur d'identité (teams) pour le donut
};

function initials(label: string): string {
  const parts = label.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Avatar à initiales. */
function Avatar({ label }: { label: string }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
      {initials(label)}
    </span>
  );
}

/** Onglets « pilule » (segmented control, style de la maquette). */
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
            "rounded px-3.5 py-1.5 text-sm font-medium transition-colors",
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

/**
 * Bandeau de synthèse de l'onglet Teams (au-dessus du tableau) : KPIs du mois +
 * donut de répartition de la conso par team + donut entrée / sortie.
 */
function TeamsOverview({ rows }: { rows: Row[] }) {
  const { t, i18n } = useTranslation("usage");
  const locale = localeTag(i18n.language);

  const totalTokens = rows.reduce((a, r) => a + r.total, 0);
  const totalCalls = rows.reduce((a, r) => a + r.calls, 0);
  const totalInput = rows.reduce((a, r) => a + r.prompt, 0);
  const totalOutput = rows.reduce((a, r) => a + r.completion, 0);
  const activeTeams = rows.filter((r) => r.total > 0).length;
  const overQuota = rows.filter((r) => r.limit !== null && r.total > r.limit).length;

  // Donut : répartition de la conso par team (top 6 + « Autres »).
  const sorted = rows.filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
  const TOP = 6;
  const teamSegments: Segment[] = sorted.slice(0, TOP).map((r, i) => ({
    label: r.name,
    value: r.total,
    // Couleur d'identité de la team si définie, sinon repli sur la palette.
    color: r.color ?? TEAM_PALETTE[i % TEAM_PALETTE.length],
  }));
  const rest = sorted.slice(TOP);
  if (rest.length > 0) {
    teamSegments.push({
      label: t("charts.others"),
      value: rest.reduce((a, r) => a + r.total, 0),
      color: "hsl(var(--muted-foreground))",
    });
  }

  const ioSegments: Segment[] = [
    { label: t("legend.input"), value: totalInput, color: DIR_INPUT },
    { label: t("legend.output"), value: totalOutput, color: DIR_OUTPUT },
  ];

  const DonutCard = ({ title, segments }: { title: string; segments: Segment[] }) => (
    <div className="rounded-lg border bg-card p-4">
      <h3 className="mb-3 text-sm font-medium text-foreground">{title}</h3>
      <div className="flex items-center gap-4">
        <Donut segments={segments} centerValue={fmtCompact(totalTokens, locale)} centerLabel={t("charts.tokens")} />
        <ul className="min-w-0 flex-1 space-y-1.5">
          {segments.map((s) => (
            <li key={s.label} className="flex items-center gap-2 text-sm">
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="truncate text-foreground" title={s.label}>
                {s.label}
              </span>
              <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{fmtCompact(s.value, locale)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={t("charts.tokens")} value={fmtCompact(totalTokens, locale)} icon={MdOutlineDataUsage} />
        <StatTile label={t("charts.calls")} value={fmtInt(totalCalls, locale)} icon={MdOutlineBolt} />
        <StatTile label={t("charts.activeTeams")} value={`${activeTeams}/${rows.length}`} icon={MdOutlineGroups} />
        <StatTile label={t("charts.overQuota")} value={overQuota} icon={MdOutlineWarningAmber} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <DonutCard title={t("charts.byTeam")} segments={teamSegments} />
        <DonutCard title={t("charts.inputOutput")} segments={ioSegments} />
      </div>
    </div>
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
    const [m, tm] = await Promise.all([getMembersUsage(), getTeamsUsage()]);
    setMembers(m.members);
    setTeams(tm.teams);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      getMembersUsage(),
      getTeamsUsage(),
      listUsers().catch(() => [] as User[]),
      listOrgs().catch(() => [] as Org[]),
    ])
      .then(([m, tm, u, o]) => {
        if (!active) return;
        setMembers(m.members);
        setTeams(tm.teams);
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
        prompt: usage?.prompt_tokens ?? 0,
        completion: usage?.completion_tokens ?? 0,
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
        prompt: m.prompt_tokens,
        completion: m.completion_tokens,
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
        prompt: usage?.prompt_tokens ?? 0,
        completion: usage?.completion_tokens ?? 0,
        calls: usage?.calls ?? 0,
        limit: usage?.limit_tokens ?? null,
        color: o.color,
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
        prompt: tm.prompt_tokens,
        completion: tm.completion_tokens,
        calls: tm.calls,
        limit: tm.limit_tokens,
      });
    }
    return rows.sort((a, b) => b.total - a.total);
  }, [teams, orgs, t]);

  const rows = tab === "members" ? memberRows : teamRows;
  const maxTotal = useMemo(() => Math.max(1, ...rows.map((r) => r.total)), [rows]);

  // Ventilation d'un sujet (ou globale) en entrée / sortie, pour barre + légende.
  const segmentsOf = useMemo(
    () =>
      (prompt: number, completion: number): ShareSegment[] => [
        { key: "input", label: t("legend.input"), value: prompt, color: DIR_INPUT },
        { key: "output", label: t("legend.output"), value: completion, color: DIR_OUTPUT },
      ],
    [t],
  );

  // Légende globale : totaux entrée / sortie cumulés sur la portée affichée.
  const legend = useMemo(() => {
    const input = rows.reduce((a, r) => a + r.prompt, 0);
    const output = rows.reduce((a, r) => a + r.completion, 0);
    return { segments: segmentsOf(input, output), total: input + output };
  }, [rows, segmentsOf]);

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
      key: "credits",
      header: `${t("table.credits")} ↓`,
      align: "right",
      className: "w-32",
      render: (r) => (
        <span className="tabular-nums font-medium" title={fmtInt(r.total, locale)}>
          {fmtCompact(r.total, locale)}
        </span>
      ),
    },
    {
      key: "share",
      header: t("table.share"),
      className: "w-[34%] min-w-[12rem]",
      render: (r) => (
        <ShareBar segments={segmentsOf(r.prompt, r.completion)} max={maxTotal} format={(n) => fmtInt(n, locale)} />
      ),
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
    <div className="space-y-5">
      {/* Fil d'Ariane */}
      <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link to="/dashboard" className="flex items-center gap-1 hover:text-foreground" aria-label={t("breadcrumb.home")}>
          <MdOutlineHome className="size-4" />
        </Link>
        <MdChevronRight className="size-4 opacity-60" />
        <span>{t("breadcrumb.usage")}</span>
        <MdChevronRight className="size-4 opacity-60" />
        <span className="text-foreground">{t(tab === "members" ? "breadcrumb.members" : "breadcrumb.teams")}</span>
      </nav>

      {/* Titre */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      {/* Contrôle de portée + période */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          tabs={[
            { id: "members", label: t("tabs.members") },
            { id: "teams", label: t("tabs.teams") },
          ]}
          active={tab}
          onChange={(id) => setTab(id as "members" | "teams")}
        />
        <span className="rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground">
          {t("period")}
        </span>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {t("actions.loading", { ns: "common" })}
        </div>
      ) : error ? (
        <ErrorText message={error} />
      ) : (
        <>
          {/* Légende : ventilation entrée / sortie (prompt / complétion) */}
          {legend.total > 0 ? (
            <ShareLegend items={legend.segments} format={(n) => fmtCompact(n, locale)} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("legendEmpty")}</p>
          )}

          {/* Bandeau de charts (onglet Teams uniquement), avant le tableau */}
          {tab === "teams" && legend.total > 0 && <TeamsOverview rows={rows} />}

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
