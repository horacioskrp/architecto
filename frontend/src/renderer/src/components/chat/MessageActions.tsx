import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, Download, RotateCcw } from "lucide-react";

import { filenameForMessage } from "@/lib/exportFile";
import { canSaveToDisk, saveToDisk } from "@/lib/saveToDisk";

interface Props {
  content: string;
  canRegenerate: boolean;
  onRegenerate: () => void;
}

/**
 * Barre d'actions d'un message assistant (copier, exporter en .md, régénérer).
 * Révélée au survol de la bulle parente (classe `group/msg`).
 */
export function MessageActions({ content, canRegenerate, onRegenerate }: Props) {
  const { t } = useTranslation("chat");
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const canSave = canSaveToDisk();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // presse-papier indisponible : on ignore silencieusement
    }
  };

  const exportMd = async () => {
    const r = await saveToDisk(filenameForMessage(content), content);
    if (!r.saved) return;
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="mt-1 flex items-center gap-1 text-muted-foreground opacity-0 transition-opacity group-hover/msg:opacity-100">
      <button
        type="button"
        onClick={copy}
        className="flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-accent hover:text-foreground"
        aria-label={t("actions.copyMessage")}
      >
        {copied ? (
          <>
            <Check className="size-3.5" /> {t("actions.copied", { ns: "common" })}
          </>
        ) : (
          <>
            <Copy className="size-3.5" /> {t("actions.copy", { ns: "common" })}
          </>
        )}
      </button>

      {canSave && (
        <button
          type="button"
          onClick={exportMd}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-accent hover:text-foreground"
          aria-label={t("actions.exportAria")}
          title={t("actions.exportTitle")}
        >
          {saved ? (
            <>
              <Check className="size-3.5" /> {t("actions.exported")}
            </>
          ) : (
            <>
              <Download className="size-3.5" /> {t("actions.export")}
            </>
          )}
        </button>
      )}

      {canRegenerate && (
        <button
          type="button"
          onClick={onRegenerate}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-accent hover:text-foreground"
          aria-label={t("actions.regenerateAria")}
        >
          <RotateCcw className="size-3.5" /> {t("actions.regenerate")}
        </button>
      )}
    </div>
  );
}
