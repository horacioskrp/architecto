import { useEffect, useMemo, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { Check, Cpu } from "lucide-react";

import type { EnabledModel } from "@/api/client";
import { cn } from "@/lib/utils";
import { modelKey } from "@/stores/ModelsStore";
import { useStores } from "@/stores/context";

/** Nom lisible d'un provider à partir de son identifiant (anthropic → Anthropic). */
function providerLabel(provider: string): string {
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

/**
 * Sélecteur de modèle du composer : choix parmi les modèles activés par
 * l'administration, groupés par provider, mémorisé par conversation. L'option
 * « par défaut » rétablit le modèle défini par l'administration. Masqué tant
 * qu'il n'y a pas au moins deux modèles au choix.
 */
export const ModelPicker = observer(function ModelPicker() {
  const { t } = useTranslation("chat");
  const { chat, models } = useStores();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const chosen = chat.model; // "" = suit le défaut
  const effective = models.resolve(chosen);
  // Affiche toujours le nom + version du modèle réellement utilisé (y compris
  // pour le défaut), avec repli sur le libellé générique si rien n'est résolu.
  const buttonLabel = effective ? models.label(effective) : t("model.default");

  // Regroupe les modèles activés par provider (ordre d'arrivée conservé).
  const groups = useMemo(() => {
    const by = new Map<string, EnabledModel[]>();
    for (const m of models.models) {
      const list = by.get(m.provider) ?? [];
      list.push(m);
      by.set(m.provider, list);
    }
    return [...by.entries()];
  }, [models.models]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  if (!models.hasChoice) return null;

  function pick(key: string): void {
    chat.setModel(key);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={t("model.title")}
        aria-label={t("model.aria")}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="group flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <Cpu className="size-3.5 shrink-0" />
        <span className="max-w-[9rem] truncate">{buttonLabel}</span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute bottom-full left-0 z-10 mb-1 max-h-72 w-60 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg scrollbar-thin"
        >
          {/* Option par défaut */}
          <button
            type="button"
            onClick={() => pick("")}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent",
              chosen === "" ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <span className="min-w-0 flex-1 truncate">
              {t("model.default")}
              {models.default && (
                <span className="ml-1.5 text-[11px] text-muted-foreground/70">
                  {models.label(models.default)}
                </span>
              )}
            </span>
            {chosen === "" && <Check className="size-3.5 shrink-0 text-foreground" />}
          </button>

          {groups.map(([provider, items]) => (
            <div key={provider}>
              <div className="px-2.5 pb-0.5 pt-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/60">
                {providerLabel(provider)}
              </div>
              {items.map((m) => {
                const key = modelKey(m);
                const selected = chosen ? key === chosen : key === effective;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => pick(key)}
                    role="option"
                    aria-selected={selected}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent",
                      selected ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{m.label}</span>
                    {m.free && (
                      <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                        {t("model.free")}
                      </span>
                    )}
                    {selected && <Check className="size-3.5 shrink-0 text-foreground" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
