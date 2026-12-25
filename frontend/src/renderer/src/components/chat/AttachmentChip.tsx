import { useTranslation } from "react-i18next";
import { FileText, X } from "lucide-react";

import { type Attachment, formatBytes } from "@/lib/attachments";
import { cn } from "@/lib/utils";

interface Props {
  attachment: Attachment;
  onRemove?: (name: string) => void;
}

/** Puce de pièce jointe : icône + nom + taille, croix de retrait optionnelle. */
export function AttachmentChip({ attachment, onRemove }: Props): JSX.Element {
  const { t } = useTranslation("chat");
  return (
    <span
      className={cn(
        "inline-flex max-w-[16rem] items-center gap-1.5 rounded-lg border border-border bg-muted/50 py-1 pl-2 text-xs text-foreground",
        onRemove ? "pr-1" : "pr-2",
      )}
      title={`${attachment.name} — ${formatBytes(attachment.size)}`}
    >
      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">{attachment.name}</span>
      <span className="shrink-0 text-[10px] text-muted-foreground/70">
        {formatBytes(attachment.size)}
      </span>
      {onRemove && (
        <button
          type="button"
          onClick={() => onRemove(attachment.name)}
          aria-label={t("attachment.remove", { name: attachment.name })}
          className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="size-3" />
        </button>
      )}
    </span>
  );
}
