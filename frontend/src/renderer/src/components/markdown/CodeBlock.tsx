import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, Download } from "lucide-react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

import { filenameForCodeBlock } from "@/lib/exportFile";
import { canSaveToDisk, saveToDisk } from "@/lib/saveToDisk";

export function CodeBlock({ language, value }: { language: string; value: string }) {
  const { t } = useTranslation("common");
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const canSave = canSaveToDisk();

  function copy(): void {
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  function save(): void {
    void saveToDisk(filenameForCodeBlock(language), value).then((r) => {
      if (!r.saved) return;
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    });
  }

  return (
    <div className="group relative my-2">
      <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        {canSave && (
          <button
            type="button"
            onClick={save}
            aria-label={t("actions.saveToFile")}
            title={t("actions.saveToFileTitle")}
            className="rounded-md border border-white/10 bg-black/40 p-1.5 text-white/70 hover:text-white"
          >
            {saved ? <Check className="size-3.5" /> : <Download className="size-3.5" />}
          </button>
        )}
        <button
          type="button"
          onClick={copy}
          aria-label={t("actions.copy")}
          className="rounded-md border border-white/10 bg-black/40 p-1.5 text-white/70 hover:text-white"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      </div>
      <SyntaxHighlighter
        language={language || "text"}
        style={oneDark}
        customStyle={{ margin: 0, borderRadius: "0.5rem", fontSize: "0.8rem" }}
      >
        {value}
      </SyntaxHighlighter>
    </div>
  );
}
