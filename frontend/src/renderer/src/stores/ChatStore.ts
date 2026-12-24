import { makeAutoObservable, reaction, runInAction, toJS } from "mobx";

import { streamChat } from "@/api/client";
import { type Attachment, foldPayload, readAttachments } from "@/lib/attachments";
import { loadConversations, saveConversations } from "@/lib/storage";
import { toolLabel } from "@/lib/toolLabels";

// Délai de debounce de la persistance. Pendant le streaming, le contenu est
// muté à chaque token ; sans debounce on réécrirait localStorage des centaines
// de fois par réponse. L'effet MobX `delay` ne s'exécute qu'après cette
// fenêtre d'inactivité, avec le dernier snapshot (état final garanti).
const PERSIST_DELAY_MS = 500;

export type MessageRole = "user" | "assistant" | "error";

export interface Message {
  role: MessageRole;
  content: string;
  attachments?: Attachment[];
}

export interface Conversation {
  id: string; // sert de thread_id backend
  title: string;
  project: string;
  messages: Message[];
  updatedAt: number; // ms epoch, pour le regroupement par date de la sidebar
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? String(Date.now());
}

function emptyConversation(): Conversation {
  return {
    id: newId(),
    title: "Nouvelle conversation",
    project: "",
    messages: [],
    updatedAt: Date.now(),
  };
}

export class ChatStore {
  conversations: Conversation[] = [];
  activeId = "";
  input = "";
  loading = false;
  activity = ""; // libellé de l'outil en cours (transparence pendant le flux)
  pendingAttachments: Attachment[] = []; // pièces jointes en attente d'envoi
  attachmentNotice = ""; // retour bref si des fichiers ont été écartés
  private controller: AbortController | null = null;

  constructor() {
    // Départ synchrone sur une conversation vide : le chargement durable est
    // asynchrone (IPC) et se fait via `hydrate()` juste après la construction.
    const first = emptyConversation();
    this.conversations = [first];
    this.activeId = first.id;

    makeAutoObservable(this);

    // Persistance debouncée : sauvegarde après une fenêtre d'inactivité, pas à
    // chaque token du flux. `toJS` produit un snapshot suivi en profondeur ;
    // l'écriture (durable ou localStorage) est différée à `PERSIST_DELAY_MS`.
    reaction(
      () => toJS(this.conversations),
      (snapshot) => {
        void saveConversations(snapshot);
      },
      { delay: PERSIST_DELAY_MS },
    );
  }

  /** Charge les conversations persistées (durable puis repli) et remplace l'état. */
  async hydrate(): Promise<void> {
    const saved = await loadConversations();
    if (saved.length === 0) return; // rien de persisté : on garde la conv vide
    const now = Date.now();
    runInAction(() => {
      // Rétro-compat : conversations persistées sans `updatedAt` → datées à l'ouverture.
      this.conversations = saved.map((c) => ({ ...c, updatedAt: c.updatedAt ?? now }));
      this.activeId = this.conversations[0].id;
    });
  }

  get active(): Conversation {
    return (
      this.conversations.find((c) => c.id === this.activeId) ?? this.conversations[0]
    );
  }

  get messages(): Message[] {
    return this.active?.messages ?? [];
  }

  get project(): string {
    return this.active?.project ?? "";
  }

  get canSend(): boolean {
    return (
      (this.input.trim().length > 0 || this.pendingAttachments.length > 0) &&
      !this.loading
    );
  }

  setInput(value: string): void {
    this.input = value;
  }

  /** Lit des fichiers et les ajoute aux pièces jointes en attente. */
  async addFiles(files: File[]): Promise<void> {
    const { accepted, rejected } = await readAttachments(
      files,
      this.pendingAttachments,
    );
    runInAction(() => {
      this.pendingAttachments.push(...accepted);
      this.attachmentNotice =
        rejected.length > 0
          ? rejected.map((r) => `${r.name} — ${r.reason}`).join(" ; ")
          : "";
    });
  }

  removeAttachment(name: string): void {
    this.pendingAttachments = this.pendingAttachments.filter((a) => a.name !== name);
  }

  clearAttachmentNotice(): void {
    this.attachmentNotice = "";
  }

  setProject(slug: string): void {
    if (this.active) this.active.project = slug;
  }

  newConversation(): void {
    const conv = emptyConversation();
    this.conversations.unshift(conv);
    this.activeId = conv.id;
    this.input = "";
    this.pendingAttachments = [];
    this.attachmentNotice = "";
  }

  selectConversation(id: string): void {
    this.activeId = id;
    this.input = "";
    this.pendingAttachments = [];
    this.attachmentNotice = "";
  }

  deleteConversation(id: string): void {
    this.conversations = this.conversations.filter((c) => c.id !== id);
    if (this.conversations.length === 0) {
      this.conversations.push(emptyConversation());
    }
    if (!this.conversations.some((c) => c.id === this.activeId)) {
      this.activeId = this.conversations[0].id;
    }
  }

  /** Interrompt le streaming en cours (le texte déjà reçu est conservé). */
  stop(): void {
    this.controller?.abort();
  }

  async send(): Promise<void> {
    const text = this.input.trim();
    const attachments = this.pendingAttachments;
    if ((!text && attachments.length === 0) || this.loading) return;

    const conv = this.active;
    conv.updatedAt = Date.now();
    conv.messages.push({
      role: "user",
      content: text,
      ...(attachments.length > 0 ? { attachments: [...attachments] } : {}),
    });
    if (conv.messages.length === 1) {
      const label = text || attachments.map((a) => a.name).join(", ");
      conv.title = label.length > 40 ? `${label.slice(0, 40)}…` : label;
    }
    this.input = "";
    this.pendingAttachments = [];
    this.attachmentNotice = "";
    await this.runStream(conv, foldPayload(text, attachments));
  }

  /** Envoie un texte donné (suggestions de l'état vide). */
  sendText(text: string): Promise<void> {
    this.input = text;
    return this.send();
  }

  /** Relance la génération depuis le dernier message utilisateur. */
  async regenerate(): Promise<void> {
    if (this.loading) return;
    const conv = this.active;
    const lastUser = [...conv.messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    // retire l'ancienne réponse (tout ce qui suit le dernier message utilisateur)
    conv.messages.splice(conv.messages.lastIndexOf(lastUser) + 1);
    await this.runStream(conv, foldPayload(lastUser.content, lastUser.attachments ?? []));
  }

  private async runStream(conv: Conversation, payload: string): Promise<void> {
    // Bulle assistant vide qu'on remplit au fil du flux (index stable).
    const idx = conv.messages.push({ role: "assistant", content: "" }) - 1;
    this.loading = true;
    this.controller = new AbortController();

    try {
      await streamChat(
        payload,
        conv.id,
        conv.project,
        {
          onDelta: (t) => {
            runInAction(() => {
              this.activity = ""; // du texte arrive : l'outil n'est plus en cours
              conv.messages[idx].content += t;
            });
          },
          onTool: (name, phase) => {
            runInAction(() => {
              this.activity = phase === "start" ? toolLabel(name) : "";
            });
          },
          onError: (e) => {
            runInAction(() => {
              if (conv.messages[idx].content) {
                conv.messages[idx].content += `\n\n_(interrompu : ${e.message})_`;
              } else {
                conv.messages[idx].role = "error";
                conv.messages[idx].content = e.message;
              }
            });
          },
        },
        this.controller.signal,
      );
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === "AbortError";
      runInAction(() => {
        if (aborted) {
          if (!conv.messages[idx].content) {
            conv.messages.splice(idx, 1);
          }
        } else if (conv.messages[idx].content) {
          conv.messages[idx].content += `\n\n_(interrompu : ${String(error)})_`;
        } else {
          conv.messages[idx].role = "error";
          conv.messages[idx].content = String(error);
        }
      });
    } finally {
      runInAction(() => {
        // Retire une bulle assistant restée vide (aucun token, pas d'erreur).
        if (
          conv.messages[idx]?.role === "assistant" &&
          !conv.messages[idx].content
        ) {
          conv.messages.splice(idx, 1);
        }
        this.activity = "";
        this.loading = false;
        this.controller = null;
      });
    }
  }
}
