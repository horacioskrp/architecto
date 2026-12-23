import { useEffect } from "react";
import { observer } from "mobx-react-lite";
import { Loader2 } from "lucide-react";

import { Modal } from "@/components/ui/modal";
import { useStores } from "@/stores/context";

const nf = new Intl.NumberFormat("fr-FR");
const fmt = (n: number): string => nf.format(n);

/** Formate une clé de jour ISO `YYYY-MM-DD` en `JJ/MM`. */
function fmtDay(key: string): string {
  const [, m, d] = key.split("-");
  return m && d ? `${d}/${m}` : key;
}

export const UsageModal = observer(function UsageModal() {
  const { ui, usage } = useStores();

  useEffect(() => {
    if (ui.usageOpen) void usage.load();
  }, [ui.usageOpen, usage]);

  const s = usage.summary;
  const byDay = s?.by_day ?? [];
  const byModel = s?.by_model ?? [];

  return (
    <Modal
      open={ui.usageOpen}
      onClose={() => ui.closeUsage()}
      title="Ma consommation"
      description="Vos tokens LLM consommés via Architecto."
    >
      {usage.error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {usage.error}
        </p>
      ) : usage.loading && !s ? (
        <div className="flex items-center justify-center py-10 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : !s || s.total_tokens === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Aucune consommation enregistrée pour l'instant. Vos échanges avec
          l'agent apparaîtront ici.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-3 gap-3">
            <Kpi label="Tokens" value={fmt(s.total_tokens)} />
            <Kpi label="Appels" value={fmt(s.calls)} />
            <Kpi
              label="Entrée / sortie"
              value={`${fmt(s.prompt_tokens)} / ${fmt(s.completion_tokens)}`}
            />
          </div>

          {byDay.length > 0 && (
            <Section title="Par jour">
              <Bars
                items={byDay.map((b) => ({ label: fmtDay(b.key), value: b.total_tokens }))}
              />
            </Section>
          )}

          {byModel.length > 0 && (
            <Section title="Par modèle">
              <div className="flex flex-wrap gap-1.5">
                {byModel.map((b) => (
                  <span
                    key={b.key}
                    className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground"
                  >
                    {b.key}
                    <span className="ml-1 font-medium text-foreground">
                      {fmt(b.total_tokens)}
                    </span>
                  </span>
                ))}
              </div>
            </Section>
          )}
        </div>
      )}
    </Modal>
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </div>
  );
}

function Bars({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((i) => (
        <div key={i.label} className="flex items-center gap-2 text-xs">
          <span className="w-12 shrink-0 text-muted-foreground tabular-nums">{i.label}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${(i.value / max) * 100}%` }}
            />
          </div>
          <span className="w-16 shrink-0 text-right tabular-nums text-foreground">
            {fmt(i.value)}
          </span>
        </div>
      ))}
    </div>
  );
}
