import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { Check, FilePlus2, FileX2, Pencil, ShieldCheck, X } from "lucide-react";

import { diffStats } from "@/lib/diffLines";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";

// Au-delà, on tronque l'aperçu du diff (les gros fichiers restent approuvables).
const MAX_DIFF_LINES = 400;

/**
 * Carte d'approbation d'une écriture proposée par l'agent (aperçu des différences).
 * Les lectures sont automatiques ; seules les écritures/éditions/suppressions passent
 * ici. « Toujours autoriser » marque le projet de confiance pour la session.
 */
export const ToolApproval = observer(function ToolApproval() {
  const { t } = useTranslation("chat");
  const { chat } = useStores();
  const pending = chat.pendingTool;
  if (!pending) return null;

  const { op, path, diff } = pending;
  const Icon = op === "write" ? FilePlus2 : op === "edit" ? Pencil : FileX2;
  const stats = diff ? diffStats(diff) : null;
  const shown = diff?.slice(0, MAX_DIFF_LINES) ?? [];
  const truncated = diff ? diff.length - shown.length : 0;

  return (
    <div className="mx-auto mb-3 w-full max-w-3xl overflow-hidden rounded-xl border border-clay/40 bg-card shadow-sm">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm">
        <Icon className="size-4 shrink-0 text-clay" />
        <span className="min-w-0 flex-1 truncate">
          {t("tool.wants")} <span className="font-medium">{t(`tool.verb.${op}`)}</span>{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{path}</code>
        </span>
        {stats && (
          <span className="shrink-0 font-mono text-xs text-muted-foreground">
            <span className="text-emerald-600 dark:text-emerald-400">+{stats.added}</span>{" "}
            <span className="text-red-600 dark:text-red-400">−{stats.removed}</span>
          </span>
        )}
      </div>

      {diff && diff.length > 0 && (
        <pre className="max-h-64 overflow-auto bg-muted/40 px-3 py-2 text-xs leading-relaxed">
          {shown.map((line, i) => (
            <div
              key={i}
              className={cn(
                "whitespace-pre-wrap",
                line.type === "add" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                line.type === "del" && "bg-red-500/10 text-red-700 dark:text-red-300",
                line.type === "ctx" && "text-muted-foreground",
              )}
            >
              {line.type === "add" ? "+" : line.type === "del" ? "-" : " "} {line.text}
            </div>
          ))}
          {truncated > 0 && (
            <div className="pt-1 text-muted-foreground">… {t("tool.moreLines", { count: truncated })}</div>
          )}
        </pre>
      )}

      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => chat.resolveTool("approve")}
          className="flex items-center gap-1.5 rounded-lg bg-clay px-3 py-1.5 text-sm font-medium text-clay-foreground shadow-sm transition-colors hover:opacity-90"
        >
          <Check className="size-4" /> {t("tool.approve")}
        </button>
        <button
          type="button"
          onClick={() => chat.resolveTool("always")}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          title={t("tool.alwaysTitle")}
        >
          <ShieldCheck className="size-4" /> {t("tool.always")}
        </button>
        <button
          type="button"
          onClick={() => chat.resolveTool("refuse")}
          className="ml-auto flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
        >
          <X className="size-4" /> {t("tool.refuse")}
        </button>
      </div>
    </div>
  );
});
