import {
  type ChangeEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { ArrowUp, Square } from "lucide-react";

import { AttachmentChip } from "@/components/chat/AttachmentChip";
import { ComposerMenu } from "@/components/chat/ComposerMenu";
import { ImageThumbs } from "@/components/chat/ImageThumbs";
import { ModelPicker } from "@/components/chat/ModelPicker";
import { ModelUsageBadge } from "@/components/chat/ModelUsageBadge";
import { ProjectPicker } from "@/components/chat/ProjectPicker";
import { Textarea } from "@/components/ui/textarea";
import { IMAGE_ACCEPT } from "@/lib/images";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";

const MAX_HEIGHT = 200;

// Types de fichiers texte/code acceptés en pièce jointe.
const ACCEPT =
  ".txt,.md,.markdown,.json,.yaml,.yml,.toml,.ini,.conf,.env,.sql,.xml,.html,.css,.scss," +
  ".ts,.tsx,.js,.jsx,.py,.rb,.go,.rs,.java,.kt,.swift,.c,.h,.cpp,.cc,.hpp,.cs,.php,.sh,.bash,.ps1," +
  ".proto,.graphql,.gql,.gradle,.tf,Dockerfile,text/*";

// Style « touche de clavier » (key cap).
const KBD =
  "inline-flex min-w-[1.4rem] items-center justify-center rounded border border-border bg-muted px-1 py-0.5 font-sans text-[10px] leading-none text-foreground shadow-sm";

export const Composer = observer(function Composer() {
  const { t } = useTranslation("chat");
  const { chat, permissions, models } = useStores();
  const canChat = permissions.can("chat:use");
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Le modèle courant lit-il les images ? Conditionne l'acceptation d'images par
  // le sélecteur de fichiers (évite de joindre une image à un modèle texte seul).
  const canVision = models.supportsVision(chat.model);
  const accept = canVision ? `${ACCEPT},${IMAGE_ACCEPT}` : ACCEPT;

  // Raccourci clavier (Ctrl/⌘+U) : ouvre le sélecteur de fichiers via un évènement
  // émis par useKeyboardShortcuts (découplage de la gestion globale des raccourcis).
  useEffect(() => {
    const onAttach = (): void => fileRef.current?.click();
    window.addEventListener("architecto:attach", onAttach);
    return () => window.removeEventListener("architecto:attach", onAttach);
  }, []);

  // Auto-agrandissement du textarea jusqu'à MAX_HEIGHT.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [chat.input]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canChat) void chat.send();
    }
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files ? [...e.target.files] : [];
    // Les images partent vers le flux vision ; le reste en pièces jointes texte.
    const images = files.filter((f) => f.type.startsWith("image/"));
    const texts = files.filter((f) => !f.type.startsWith("image/"));
    if (images.length > 0) void chat.addImages(images);
    if (texts.length > 0) void chat.addFiles(texts);
    e.target.value = ""; // permet de re-sélectionner le même fichier
  }

  if (!canChat) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pb-4">
        <div
          role="note"
          className="rounded-[1.4rem] border border-border bg-muted/40 p-4 text-center text-sm text-muted-foreground"
        >
          {t("noPermission")}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4">
      <div className="flex flex-col gap-2 rounded-[1.6rem] border border-border bg-card p-2.5 shadow-sm transition-all focus-within:border-clay/40 focus-within:shadow-md focus-within:ring-1 focus-within:ring-clay/20">
        {chat.pendingAttachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-1">
            {chat.pendingAttachments.map((a) => (
              <AttachmentChip
                key={a.name}
                attachment={a}
                onRemove={(name) => chat.removeAttachment(name)}
              />
            ))}
          </div>
        )}
        {chat.pendingImages.length > 0 && (
          <div className="px-1">
            <ImageThumbs
              images={chat.pendingImages}
              onRemove={(name) => chat.removeImage(name)}
            />
          </div>
        )}
        {chat.attachmentNotice && (
          <p role="alert" className="px-2 text-[11px] text-destructive">
            {t("notAttached", { notice: chat.attachmentNotice })}
          </p>
        )}

        <Textarea
          ref={areaRef}
          value={chat.input}
          onChange={(e) => chat.setInput(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={t("placeholder")}
          aria-label={t("messageAria")}
          className="max-h-[200px] px-2 py-1.5 leading-6 scrollbar-thin"
        />

        <div className="flex items-center justify-between gap-2">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={accept}
            onChange={onPick}
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
          />
          <ComposerMenu onAttach={() => fileRef.current?.click()} />

          {chat.loading ? (
            <button
              type="button"
              onClick={() => chat.stop()}
              aria-label={t("stop")}
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-clay text-clay-foreground shadow-sm transition-colors hover:bg-clay/90"
            >
              <Square className="size-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void chat.send()}
              disabled={!chat.canSend}
              aria-label={t("send")}
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                chat.canSend
                  ? "bg-clay text-clay-foreground shadow-sm hover:bg-clay/90"
                  : "bg-muted text-muted-foreground",
              )}
            >
              <ArrowUp className="size-4" />
            </button>
          )}
        </div>
      </div>

      {/* Barre méta façon Claude : projet + modèle à gauche, raccourcis à droite */}
      <div className="mt-2 flex items-center justify-between gap-2 px-1.5">
        <div className="flex min-w-0 items-center gap-0.5 text-foreground">
          <ProjectPicker />
          <ModelPicker />
          <ModelUsageBadge />
        </div>
        <p className="hidden shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground/70 sm:flex">
          <kbd className={KBD}>⏎</kbd>
          <span>{t("hintSend")}</span>
          <span className="opacity-40">·</span>
          <kbd className={KBD}>⇧</kbd>
          <span className="opacity-60">+</span>
          <kbd className={KBD}>⏎</kbd>
          <span>{t("hintNewline")}</span>
        </p>
      </div>
    </div>
  );
});
