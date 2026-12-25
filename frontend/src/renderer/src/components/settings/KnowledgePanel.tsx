import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";

import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";

const ACCEPT = ".md,.txt,.pdf";

export const KnowledgePanel = observer(function KnowledgePanel() {
  const { t } = useTranslation("settings");
  const { knowledge } = useStores();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    void knowledge.load();
  }, [knowledge]);

  const onFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    void knowledge.ingest([...list]);
  };

  const result = knowledge.lastResult;

  return (
    <div className="flex flex-col gap-4">
      {/* Zone de dépôt */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFiles(e.dataTransfer.files);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition-colors",
          dragging
            ? "border-clay bg-clay/5"
            : "border-border hover:border-muted-foreground/40 hover:bg-accent/40",
        )}
      >
        {knowledge.busy ? (
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        ) : (
          <Upload className="size-6 text-muted-foreground" />
        )}
        <div className="text-sm">
          <span className="font-medium">{t("knowledge.dropTitle")}</span>
          <p className="text-xs text-muted-foreground">{t("knowledge.dropHint")}</p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => {
            onFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {knowledge.error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {knowledge.error}
        </p>
      )}

      {result && (
        <p className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {t("knowledge.processed", { count: result.processed })} ·{" "}
          {t("knowledge.unchanged", { count: result.skipped_unchanged })} ·{" "}
          {t("knowledge.chunksCreated", { count: result.chunks })}
          {result.rejected.length > 0 && (
            <> · {t("knowledge.rejected", { list: result.rejected.join(", ") })}</>
          )}
        </p>
      )}

      {/* Liste des sources */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
          <span>
            {t("knowledge.documents", { count: knowledge.sources.length })} ·{" "}
            {t("knowledge.chunks", { count: knowledge.totalChunks })}
          </span>
          {knowledge.loading && <Loader2 className="size-3.5 animate-spin" />}
        </div>

        {knowledge.loaded && knowledge.sources.length === 0 && !knowledge.loading ? (
          <p className="px-1 py-6 text-center text-sm text-muted-foreground">
            {t("knowledge.empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {knowledge.sources.map((s) => (
              <li
                key={s.source}
                className="group flex items-center gap-2 rounded-lg border border-border px-3 py-2"
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={s.source}>
                    {s.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.source} · {t("knowledge.chunks", { count: s.chunk_count })}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t("knowledge.deleteAria", { title: s.title })}
                  disabled={knowledge.busy}
                  onClick={() => void knowledge.remove(s.source)}
                  className="shrink-0 rounded p-1 text-muted-foreground transition hover:text-destructive disabled:opacity-40"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
});
