// Helpers de visualisation partagés (Dashboard + Usage). Charts SVG/CSS maison,
// sans dépendance externe, pilotés par les tokens de thème (HSL CSS vars).
import type { ComponentType } from "react";
import { MdArrowOutward } from "react-icons/md";
import { Link } from "react-router-dom";

import { cn } from "@/lib/cn";

export const BRAND = "hsl(var(--brand))";
export const SLATE = "hsl(var(--muted-foreground))";

/** Entier formaté selon la locale active (séparateurs de milliers). */
export function fmtInt(n: number, locale: string): string {
  return n.toLocaleString(locale);
}

/** Clé de bucket temporel → libellé court selon la granularité. */
export function fmtBucket(key: string, granularity: "hour" | "day", locale: string): string {
  if (granularity === "hour") return `${key.slice(11, 13)} h`;
  const d = new Date(`${key}T00:00:00`);
  return Number.isNaN(d.getTime()) ? key : d.toLocaleDateString(locale, { day: "2-digit", month: "short" });
}

export type Segment = { label: string; value: number; color: string };

/** Entier en notation compacte selon la locale (ex. 18.2K, 1.3M). */
export function fmtCompact(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

// Segment d'une barre de répartition : une catégorie (clé) et sa valeur.
export type ShareSegment = { key: string; label: string; value: number; color: string };

/**
 * Barre de répartition : largeur totale ∝ `total/max` (magnitude du sujet),
 * elle-même segmentée par catégorie (code couleur). Le reste jusqu'à `max` =
 * piste atténuée. Générique : ici ventilée entrée / sortie (prompt / complétion).
 */
export function ShareBar({
  segments,
  max,
  format,
}: {
  segments: ShareSegment[];
  max: number;
  format: (n: number) => string;
}) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  const fillPct = max > 0 && total > 0 ? Math.max(1.5, (total / max) * 100) : 0;
  return (
    <div className="flex h-2.5 w-full min-w-[8rem] overflow-hidden rounded-full bg-muted/60">
      <div className="flex h-full" style={{ width: `${fillPct}%` }}>
        {segments.map((s) => (
          <span
            key={s.key}
            className="h-full"
            style={{
              width: `${total > 0 ? (s.value / total) * 100 : 0}%`,
              backgroundColor: s.color,
            }}
            title={`${s.label} · ${format(s.value)}`}
          />
        ))}
      </div>
    </div>
  );
}

/** Légende : pastille colorée + libellé de catégorie + total. */
export function ShareLegend({
  items,
  format,
}: {
  items: ShareSegment[];
  format: (n: number) => string;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {items.map((it) => (
        <span key={it.key} className="flex items-center gap-2 text-sm">
          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: it.color }} />
          <span className="font-medium text-foreground">{it.label}</span>
          <span className="tabular-nums text-muted-foreground">{format(it.value)}</span>
        </span>
      ))}
    </div>
  );
}

/** Anneau de proportions (donut) avec valeur + libellé au centre. */
export function Donut({
  segments,
  centerValue,
  centerLabel,
}: {
  segments: Segment[];
  centerValue: string;
  centerLabel: string;
}) {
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

/**
 * Tuile de KPI (libellé + valeur + icône). `loading` → squelette pulsé.
 * `to` → la tuile devient un lien (affordance de survol + flèche).
 * `hint` → sous-titre optionnel sous la valeur (ex. modèle par défaut).
 */
export function StatTile({
  label,
  value,
  icon: Icon,
  loading = false,
  to,
  hint,
}: {
  label: string;
  value: string | number;
  icon: ComponentType<{ className?: string }>;
  loading?: boolean;
  to?: string;
  hint?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {to ? (
          <MdArrowOutward className="size-4 text-muted-foreground/60 transition-colors group-hover:text-brand" />
        ) : (
          <Icon className="size-4 text-muted-foreground" />
        )}
      </div>
      {loading ? (
        <div className="mt-2 h-8 w-12 animate-pulse rounded bg-muted" />
      ) : (
        <>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{value}</div>
          {hint && <div className="mt-0.5 truncate text-xs text-muted-foreground" title={hint}>{hint}</div>}
        </>
      )}
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={cn(
          "group block rounded-lg border bg-card p-4 transition-colors",
          "hover:border-brand/40 hover:bg-accent/40",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
        )}
      >
        {body}
      </Link>
    );
  }

  return <div className="rounded-lg border bg-card p-4">{body}</div>;
}

/** Mini-barre horizontale (proportion d'une valeur par rapport au max). */
export function Bar({ value, max, label, right }: { value: number; max: number; label: string; right: string }) {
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

/** Part consommée d'un quota (0..1, bornée). `null` si pas de plafond. */
export function quotaRatio(used: number, limit: number | null): number | null {
  if (limit === null) return null;
  if (limit <= 0) return used > 0 ? 1 : 0;
  return Math.min(used / limit, 1);
}

/**
 * Jauge conso/plafond mensuel.
 *
 * `limit=null` → illimité (barre neutre + libellé). Sinon barre de remplissage ;
 * **rouge au-delà du plafond** (seuil d'alerte orange à 80 %).
 */
export function QuotaGauge({
  used,
  limit,
  locale,
  unlimitedLabel,
}: {
  used: number;
  limit: number | null;
  locale: string;
  unlimitedLabel: string;
}) {
  if (limit === null) {
    return (
      <div className="flex items-center gap-2">
        <span className="h-2 w-28 overflow-hidden rounded-full bg-muted">
          <span className="block h-full w-full rounded-full bg-muted-foreground/25" />
        </span>
        <span className="text-xs text-muted-foreground">{unlimitedLabel}</span>
      </div>
    );
  }
  const ratio = limit > 0 ? used / limit : used > 0 ? Infinity : 0;
  const over = ratio > 1;
  const pct = Math.round((Number.isFinite(ratio) ? Math.min(ratio, 1) : 1) * 100);
  const tone = over ? "bg-destructive" : ratio >= 0.8 ? "bg-amber-500" : "bg-brand";
  const label = `${fmtInt(used, locale)} / ${fmtInt(limit, locale)}`;
  return (
    <div className="flex items-center gap-2">
      <span className="h-2 w-28 overflow-hidden rounded-full bg-muted">
        <span className={cn("block h-full rounded-full", tone)} style={{ width: `${Math.max(2, pct)}%` }} />
      </span>
      <span className={cn("text-xs tabular-nums", over ? "font-semibold text-destructive" : "text-muted-foreground")}>
        {label}
      </span>
    </div>
  );
}
