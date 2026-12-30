import { makeAutoObservable, reaction, runInAction, toJS } from "mobx";

import i18n from "@/i18n";
import { resumeChat, streamChat } from "@/api/client";
import { type Attachment, foldPayload, readAttachments } from "@/lib/attachments";
import { type ImageAttachment, readImages } from "@/lib/images";
import { type DiffLine, diffLines } from "@/lib/diffLines";
import { loadConversations, saveConversations } from "@/lib/storage";
import { toolLabel } from "@/lib/toolLabels";
import type { WorkspaceOp } from "@/stores/WorkspaceStore";

// Accès minimal à l'espace de travail dont la boucle d'outils a besoin.
interface WorkspaceAccess {
  run(
    op: "list" | "read" | "write" | "edit" | "delete",
    slug: string,
    args: Record<string, unknown>,
  ): Promise<WorkspaceOp>;
  rootFor(slug: string): string | undefined;
  isTrusted(slug: string): boolean;
  trust(slug: string): void;
}

/** Nom lisible (dernier segment) du dossier associé à un projet, ou "" si aucun. */
function workspaceName(root: string | undefined): string {
  if (!root) return "";
  return (
    root
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() ?? ""
  );
}

// Décision de l'utilisateur sur une opération d'écriture proposée par l'agent.
export type ToolDecision = "approve" | "always" | "refuse";

// Demande d'écriture en attente d'approbation (alimente la carte ToolApproval).
export interface PendingTool {
  op: "write" | "edit" | "delete";
  path: string;
  diff?: DiffLine[];
  resolve: (decision: ToolDecision) => void;
}

// Opérations fichier exécutées sans demander (lecture seule, dans le dossier autorisé).
const AUTO_OPS = new Set(["list", "read"]);
// Garde-fou : nombre maximum d'allers-retours d'outils par tour.
const MAX_TOOL_HOPS = 50;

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
  images?: ImageAttachment[];
}

export interface Conversation {
  id: string; // sert de thread_id backend
  title: string;
  project: string;
  model?: string; // clé "provider:model_id" ; absent = modèle par défaut
  messages: Message[];
  updatedAt: number; // ms epoch, pour le regroupement par date de la sidebar
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? String(Date.now());
}

function emptyConversation(): Conversation {
  return {
    id: newId(),
    title: i18n.t("chat:defaultTitle"),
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
  pendingImages: ImageAttachment[] = []; // images en attente (modèle vision)
  attachmentNotice = ""; // retour bref si des fichiers ont été écartés
  pendingTool: PendingTool | null = null; // écriture en attente d'approbation
  private controller: AbortController | null = null;
  private workspace: WorkspaceAccess | null = null;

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

  /** Clé du modèle choisi pour la conversation active ("" = défaut). */
  get model(): string {
    return this.active?.model ?? "";
  }

  get canSend(): boolean {
    return (
      (this.input.trim().length > 0 ||
        this.pendingAttachments.length > 0 ||
        this.pendingImages.length > 0) &&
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

  /** Lit des images et les ajoute aux images en attente (sélecteur du menu). */
  async addImages(files: File[]): Promise<void> {
    const { accepted, rejected } = await readImages(files, this.pendingImages);
    runInAction(() => {
      this.pendingImages.push(...accepted);
      this.attachmentNotice =
        rejected.length > 0
          ? rejected.map((r) => `${r.name} — ${r.reason}`).join(" ; ")
          : "";
    });
  }

  removeImage(name: string): void {
    this.pendingImages = this.pendingImages.filter((a) => a.name !== name);
  }

  clearAttachmentNotice(): void {
    this.attachmentNotice = "";
  }

  setProject(slug: string): void {
    if (this.active) this.active.project = slug;
  }

  /** Choisit le modèle de la conversation active ("" rétablit le défaut). */
  setModel(key: string): void {
    if (this.active) this.active.model = key || undefined;
  }

  newConversation(): void {
    const conv = emptyConversation();
    this.conversations.unshift(conv);
    this.activeId = conv.id;
    this.input = "";
    this.pendingAttachments = [];
    this.pendingImages = [];
    this.attachmentNotice = "";
  }

  selectConversation(id: string): void {
    this.activeId = id;
    this.input = "";
    this.pendingAttachments = [];
    this.pendingImages = [];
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
    // Débloque une éventuelle approbation en attente (sera ignorée car annulée).
    this.pendingTool?.resolve("refuse");
  }

  async send(): Promise<void> {
    const text = this.input.trim();
    const attachments = this.pendingAttachments;
    const images = this.pendingImages;
    if ((!text && attachments.length === 0 && images.length === 0) || this.loading) return;

    const conv = this.active;
    conv.updatedAt = Date.now();
    conv.messages.push({
      role: "user",
      content: text,
      ...(attachments.length > 0 ? { attachments: [...attachments] } : {}),
      ...(images.length > 0 ? { images: [...images] } : {}),
    });
    if (conv.messages.length === 1) {
      const label =
        text ||
        [...attachments.map((a) => a.name), ...images.map((i) => i.name)].join(", ");
      conv.title = label.length > 40 ? `${label.slice(0, 40)}…` : label;
    }
    this.input = "";
    this.pendingAttachments = [];
    this.pendingImages = [];
    this.attachmentNotice = "";
    await this.runStream(
      conv,
      foldPayload(text, attachments),
      images.map((i) => i.dataUrl),
    );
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
    await this.runStream(
      conv,
      foldPayload(lastUser.content, lastUser.attachments ?? []),
      (lastUser.images ?? []).map((i) => i.dataUrl),
    );
  }

  /** Injecte l'accès à l'espace de travail (câblé par le RootStore). */
  setWorkspace(ws: WorkspaceAccess): void {
    this.workspace = ws;
  }

  /** L'utilisateur tranche une écriture proposée (carte ToolApproval). */
  resolveTool(decision: ToolDecision): void {
    this.pendingTool?.resolve(decision);
  }

  private async runStream(
    conv: Conversation,
    payload: string,
    images: string[] = [],
  ): Promise<void> {
    // Bulle assistant vide qu'on remplit au fil du flux (index stable).
    const idx = conv.messages.push({ role: "assistant", content: "" }) - 1;
    this.loading = true;
    this.controller = new AbortController();
    const signal = this.controller.signal;

    // Dernière demande d'opération fichier reçue (fin du tour) : traitée hors du flux.
    let pendingReq: { op: string; args: Record<string, unknown> } | null = null;
    const handlers = {
      onDelta: (t: string) => {
        runInAction(() => {
          this.activity = ""; // du texte arrive : l'outil n'est plus en cours
          conv.messages[idx].content += t;
        });
      },
      onTool: (name: string, phase: "start" | "end") => {
        runInAction(() => {
          this.activity = phase === "start" ? toolLabel(name) : "";
        });
      },
      onToolRequest: (op: string, args: Record<string, unknown>) => {
        pendingReq = { op, args };
      },
      onError: (e: Error) => {
        runInAction(() => {
          if (conv.messages[idx].content) {
            conv.messages[idx].content += `\n\n_${i18n.t("chat:interrupted", { reason: e.message })}_`;
          } else {
            conv.messages[idx].role = "error";
            conv.messages[idx].content = e.message;
          }
        });
      },
    };

    const workspace = workspaceName(this.workspace?.rootFor(conv.project));
    try {
      await streamChat(
        payload,
        conv.id,
        conv.project,
        workspace,
        handlers,
        signal,
        conv.model ?? "",
        images,
      );
      // Boucle d'outils : tant que l'agent demande une opération fichier, on
      // l'exécute (lecture auto / écriture approuvée) puis on reprend le tour.
      let hops = 0;
      while (pendingReq && hops < MAX_TOOL_HOPS) {
        hops++;
        const req: { op: string; args: Record<string, unknown> } = pendingReq;
        pendingReq = null;
        const result = await this.handleToolRequest(conv, req);
        if (result === null) break; // annulé (stop)
        await resumeChat(result, conv.id, conv.project, handlers, signal, conv.model ?? "");
      }
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === "AbortError";
      runInAction(() => {
        if (aborted) {
          if (!conv.messages[idx].content) conv.messages.splice(idx, 1);
        } else if (conv.messages[idx].content) {
          conv.messages[idx].content += `\n\n_${i18n.t("chat:interrupted", { reason: String(error) })}_`;
        } else {
          conv.messages[idx].role = "error";
          conv.messages[idx].content = String(error);
        }
      });
    } finally {
      runInAction(() => {
        if (conv.messages[idx]?.role === "assistant" && !conv.messages[idx].content) {
          conv.messages.splice(idx, 1);
        }
        this.pendingTool = null;
        this.activity = "";
        this.loading = false;
        this.controller = null;
      });
    }
  }

  /**
   * Exécute une opération fichier demandée par l'agent et renvoie le texte à lui
   * retourner (devient un ToolMessage). Lectures auto ; écritures approuvées (sauf
   * projet de confiance). Renvoie `null` si l'utilisateur a interrompu (stop).
   */
  private async handleToolRequest(
    conv: Conversation,
    req: { op: string; args: Record<string, unknown> },
  ): Promise<string | null> {
    const ws = this.workspace;
    if (!ws) return "ERREUR : espace de travail indisponible.";
    const slug = conv.project;
    if (!slug) return "ERREUR : aucun projet associé. Associez un dossier à ce projet.";
    const op = req.op;
    const path = String(req.args["path"] ?? "");

    // Lectures : exécutées sans redemander, dans le dossier autorisé.
    if (AUTO_OPS.has(op)) {
      runInAction(() => {
        this.activity =
          op === "read"
            ? i18n.t("chat:activity.read", { path })
            : i18n.t("chat:activity.list", { path: path || "." });
      });
      return this.fsResultText(op, path, await ws.run(op as "list" | "read", slug, req.args));
    }

    if (op !== "write" && op !== "edit" && op !== "delete") {
      return `ERREUR : opération inconnue « ${op} ».`;
    }

    // Écritures : approbation (sauf projet de confiance).
    if (!ws.isTrusted(slug)) {
      const diff = op === "delete" ? undefined : await this.buildDiff(ws, slug, op, path, req.args);
      const decision = await new Promise<ToolDecision>((resolve) => {
        runInAction(() => {
          this.activity = i18n.t("chat:activity.awaitingApproval");
          this.pendingTool = { op, path, diff, resolve };
        });
      });
      runInAction(() => {
        this.pendingTool = null;
      });
      if (signalAborted(this.controller)) return null;
      if (decision === "refuse") return `Refusé par l'utilisateur : ${op} ${path}.`;
      if (decision === "always") ws.trust(slug);
    }

    runInAction(() => {
      this.activity =
        op === "delete"
          ? i18n.t("chat:activity.delete", { path })
          : i18n.t("chat:activity.write", { path });
    });
    return this.fsResultText(op, path, await ws.run(op, slug, req.args));
  }

  /** Calcule le diff avant/après pour l'aperçu d'une écriture ou édition. */
  private async buildDiff(
    ws: WorkspaceAccess,
    slug: string,
    op: "write" | "edit",
    path: string,
    args: Record<string, unknown>,
  ): Promise<DiffLine[]> {
    const read = await ws.run("read", slug, { path });
    const before = read.ok && typeof read["content"] === "string" ? (read["content"] as string) : "";
    let after: string;
    if (op === "write") {
      after = String(args["content"] ?? "");
    } else {
      const oldStr = String(args["old"] ?? "");
      const newStr = String(args["new"] ?? "");
      if (!oldStr) after = before;
      else if (args["replaceAll"]) after = before.split(oldStr).join(newStr);
      else after = before.replace(oldStr, newStr);
    }
    return diffLines(before, after);
  }

  /** Formate le résultat d'une opération fichier en texte pour l'agent. */
  private fsResultText(op: string, path: string, r: WorkspaceOp): string {
    if (!r.ok) return `ERREUR : ${r.error}`;
    switch (op) {
      case "list":
        return `Contenu de ${path || "."} :\n${JSON.stringify(r["entries"] ?? [])}`;
      case "read":
        return String(r["content"] ?? "");
      case "write":
        return `OK : écrit ${path} (${r["bytes"] ?? 0} o).`;
      case "edit":
        return `OK : ${r["replacements"] ?? 0} remplacement(s) dans ${path}.`;
      case "delete":
        return `OK : supprimé ${path}.`;
      default:
        return "OK.";
    }
  }
}

/** L'opération a-t-elle été interrompue (bouton Stop) ? */
function signalAborted(controller: AbortController | null): boolean {
  return Boolean(controller?.signal.aborted);
}
