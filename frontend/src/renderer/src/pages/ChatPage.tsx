import { useEffect, useRef } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";

import { AttachmentChip } from "@/components/chat/AttachmentChip";
import { Composer } from "@/components/chat/Composer";
import { ImageThumbs } from "@/components/chat/ImageThumbs";
import { MessageActions } from "@/components/chat/MessageActions";
import { ToolApproval } from "@/components/chat/ToolApproval";
import { ErrorBoundary, InlineErrorFallback } from "@/components/ErrorBoundary";
import { LogoMark } from "@/components/layout/Brand";
import { Markdown } from "@/components/markdown/Markdown";
import type { Attachment } from "@/lib/attachments";
import type { ImageAttachment } from "@/lib/images";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";

export const ChatPage = observer(function ChatPage() {
  const { t } = useTranslation("chat");
  const { chat, permissions } = useStores();
  const canChat = permissions.can("chat:use");
  const endRef = useRef<HTMLDivElement>(null);
  const starters = t("starters", { returnObjects: true }) as string[];

  const count = chat.messages.length;
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [count, chat.loading, chat.activeId]);

  const empty = count === 0;
  const last = chat.messages[count - 1];
  // Ligne de statut : activité d'outil, ou attente avant le premier token.
  const status = chat.loading
    ? chat.activity || (!last || last.content.length === 0 ? t("thinking") : "")
    : "";

  return (
    <div className="flex h-full flex-col">
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {empty ? (
          <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-4 text-center">
            <LogoMark className="mb-5 size-11 rounded-2xl" />
            <h1 className="font-serif text-[2rem] font-medium leading-tight tracking-tight text-foreground">
              {t("emptyTitle")}
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
              {t("emptyBody")}
            </p>
            {canChat && (
              <div className="mt-7 grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                {starters.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void chat.sendText(prompt)}
                    className="rounded-xl border border-border/80 bg-card/60 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:border-clay/40 hover:bg-accent hover:text-foreground"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div
            className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8"
            aria-live="polite"
            aria-relevant="additions text"
          >
            {chat.messages.map((m, i) => (
              <div key={i} className="group/msg">
                <ErrorBoundary
                  fallback={(error, reset) => (
                    <InlineErrorFallback error={error} reset={reset} />
                  )}
                >
                  <Message
                    role={m.role}
                    content={m.content}
                    attachments={m.attachments}
                    images={m.images}
                  />
                </ErrorBoundary>
                {m.role === "assistant" && m.content && (
                  <div className="pl-9">
                    <MessageActions
                      content={m.content}
                      canRegenerate={i === count - 1 && !chat.loading}
                      onRegenerate={() => void chat.regenerate()}
                    />
                  </div>
                )}
              </div>
            ))}
            {status && (
              <div
                role="status"
                className="flex items-center gap-2 pl-9 text-sm text-muted-foreground"
              >
                <span className="size-2 animate-pulse rounded-full bg-clay" />
                {chat.activity ? `⚙️ ${status}…` : status}
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <ToolApproval />
      <Composer />
    </div>
  );
});

function Message({
  role,
  content,
  attachments,
  images,
}: {
  role: string;
  content: string;
  attachments?: Attachment[];
  images?: ImageAttachment[];
}) {
  if (role === "user") {
    return (
      <div className="flex flex-col items-end gap-1.5">
        {content && (
          <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-muted px-4 py-2.5 text-sm text-foreground">
            {content}
          </div>
        )}
        {images && images.length > 0 && (
          <div className="flex max-w-[85%] justify-end">
            <ImageThumbs images={images} />
          </div>
        )}
        {attachments && attachments.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            {attachments.map((a) => (
              <AttachmentChip key={a.name} attachment={a} />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (role === "error") {
    return (
      <div className="flex items-start gap-3">
        <LogoMark className="mt-0.5 size-6 rounded-md" />
        <div className="min-w-0 flex-1 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          {content}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <LogoMark className="mt-0.5 size-6 rounded-md" />
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-xs font-medium text-muted-foreground">Architecto</div>
        <div className={cn("text-sm leading-relaxed")}>
          <Markdown content={content} />
        </div>
      </div>
    </div>
  );
}
