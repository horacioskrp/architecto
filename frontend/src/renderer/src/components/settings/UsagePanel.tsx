import { type ReactNode, useEffect } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";

import { useStores } from "@/stores/context";
import { localeTag } from "@/i18n";

const fmt = (n: number, locale: string): string => new Intl.NumberFormat(locale).format(n);

/** Formate une clé de jour ISO `YYYY-MM-DD` en `JJ/MM`. */
function fmtDay(key: string): string {
  const [, m, d] = key.split("-");
  return m && d ? `${d}/${m}` : key;
}

export const UsagePanel = observer(function UsagePanel() {
  const { t, i18n } = useTranslation("settings");
  const locale = localeTag(i18n.language);
  const { usage } = useStores();

  useEffect(() => {
    void usage.load();
  }, [usage]);

  const s = usage.summary;
  const byDay = s?.by_day ?? [];
  const byModel = s?.by_model ?? [];

  if (usage.error) {
    return (
      <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
        {usage.error}
      </p>
    );
  }
  if (usage.loading && !s) {
    return (
      <div className="flex items-center justify-center py-10 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }
  if (!s || s.total_tokens === 0) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        {t("usage.empty")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-3">
        <Kpi label={t("usage.tokens")} value={fmt(s.total_tokens, locale)} />
        <Kpi label={t("usage.calls")} value={fmt(s.calls, locale)} />
        <Kpi
          label={t("usage.inOut")}
          value={`${fmt(s.prompt_tokens, locale)} / ${fmt(s.completion_tokens, locale)}`}
        />
      </div>

      {byDay.length > 0 && (
        <Section title={t("usage.byDay")}>
          <Bars
            items={byDay.map((b) => ({ label: fmtDay(b.key), value: b.total_tokens }))}
            locale={locale}
          />
        </Section>
      )}

      {byModel.length > 0 && (
        <Section title={t("usage.byModel")}>
          <div className="flex flex-wrap gap-1.5">
            {byModel.map((b) => (
              <span
                key={b.key}
                className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground"
              >
                {b.key}
                <span className="ml-1 font-medium text-foreground">{fmt(b.total_tokens, locale)}</span>
              </span>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
});

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-lg font-semibold tabular-nums" title={value}>
        {value}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </div>
  );
}

function Bars({ items, locale }: { items: { label: string; value: number }[]; locale: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((i) => (
        <div key={i.label} className="flex items-center gap-2 text-xs">
          <span className="w-12 shrink-0 text-muted-foreground tabular-nums">{i.label}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-clay"
              style={{ width: `${(i.value / max) * 100}%` }}
            />
          </div>
          <span className="w-16 shrink-0 text-right tabular-nums text-foreground">
            {fmt(i.value, locale)}
          </span>
        </div>
      ))}
    </div>
  );
}
