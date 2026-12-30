// En Electron il n'y a pas de proxy nginx : on appelle le backend en URL absolue.
// Surchargeable au build via VITE_API_BASE_URL.
import i18n from "@/i18n";
import type { components } from "@/api/schema";
import { authBridge } from "@/stores/AuthStore";

const API_HOST = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";
const BASE = `${API_HOST}/api/v1`;

// Handler invoqué quand une requête revient 401 (session expirée/révoquée).
// Enregistré par le RootStore pour repasser l'app à l'écran de login.
let unauthorizedHandler: (() => void) | null = null;

/** Enregistre (ou retire avec `null`) le handler de session expirée. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

/**
 * `fetch` enrichi : sur 401 (non authentifié / jeton expiré ou révoqué), notifie
 * le handler pour déclencher le retour à l'écran de connexion. Un 403
 * (authentifié mais sans permission) ne déconnecte pas.
 */
async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await globalThis.fetch(input, init);
  if (res.status === 401) unauthorizedHandler?.();
  return res;
}

/**
 * En-tête d'autorisation si l'auth est active : le token est demandé au main
 * process (qui le rafraîchit au besoin). Hors Electron ou auth désactivée,
 * renvoie un objet vide — aucune requête n'est modifiée.
 */
export async function authHeaders(): Promise<Record<string, string>> {
  const bridge = authBridge();
  if (!bridge) return {};
  const token = await bridge.getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Types dérivés de l'OpenAPI du backend (fichier généré `schema.d.ts`, via le
// script `gen:api`). Source de vérité unique : pas de dérive front/back.
type Schemas = components["schemas"];

export type ChatResponse = Schemas["ChatResponse"];
export type KnowledgeSource = Schemas["SourceOut"];
export type IngestResult = Schemas["IngestResult"];
export type DecisionProject = Schemas["ProjectOut"];
export type Decision = Schemas["DecisionOut"];
export type Me = Schemas["Me"];
export type UserUsage = Schemas["UserUsageOut"];
export type EnabledModels = Schemas["EnabledModelsOut"];
export type EnabledModel = Schemas["EnabledModelOut"];

/** Modèles LLM activés + clé du modèle par défaut (sélecteur du composer). */
export async function fetchModels(): Promise<EnabledModels> {
  const res = await apiFetch(`${BASE}/models`, { headers: { ...(await authHeaders()) } });
  if (!res.ok) throw new Error(`Erreur API : ${res.status}`);
  return res.json() as Promise<EnabledModels>;
}

/** Identité corp courante : rôles + permissions effectives (gating de l'UI). */
export async function fetchMe(): Promise<Me> {
  const res = await apiFetch(`${BASE}/me`, {
    headers: { ...(await authHeaders()) },
  });
  if (!res.ok) {
    throw new Error(`Erreur API : ${res.status}`);
  }
  return res.json() as Promise<Me>;
}

/** Consommation de tokens de l'utilisateur courant (self-service). */
export async function fetchMyUsage(): Promise<UserUsage> {
  const res = await apiFetch(`${BASE}/me/usage`, {
    headers: { ...(await authHeaders()) },
  });
  if (!res.ok) {
    throw new Error(`Erreur API : ${res.status}`);
  }
  return res.json() as Promise<UserUsage>;
}

export async function sendChat(
  message: string,
  threadId = "default",
  project = "",
): Promise<ChatResponse> {
  const res = await apiFetch(`${BASE}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify({ message, thread_id: threadId, project }),
  });
  if (!res.ok) {
    throw new Error(`Erreur API : ${res.status}`);
  }
  return res.json() as Promise<ChatResponse>;
}

export interface StreamHandlers {
  onDelta: (text: string) => void;
  onTool?: (name: string, phase: "start" | "end") => void;
  /** L'agent demande une opération fichier à exécuter par le client (interrupt). */
  onToolRequest?: (op: string, args: Record<string, unknown>) => void;
  onDone?: () => void;
  onError?: (error: Error) => void;
}

/**
 * Consomme un flux SSE (`/chat/stream` ou `/chat/resume`) et relaie les évènements.
 * On lit le corps manuellement : `EventSource` ne gère pas POST.
 */
async function consumeSse(res: Response, handlers: StreamHandlers): Promise<void> {
  if (!res.ok || !res.body) {
    throw new Error(`Erreur API : ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // Les trames SSE sont séparées par une ligne vide.
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);

      const line = frame.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;

      let evt: {
        type: string;
        text?: string;
        message?: string;
        name?: string;
        phase?: "start" | "end";
        op?: string;
        args?: Record<string, unknown>;
      };
      try {
        evt = JSON.parse(raw);
      } catch {
        continue;
      }
      if (evt.type === "delta" && evt.text) handlers.onDelta(evt.text);
      else if (evt.type === "tool" && evt.name && evt.phase) {
        handlers.onTool?.(evt.name, evt.phase);
      } else if (evt.type === "tool_request" && evt.op) {
        handlers.onToolRequest?.(evt.op, evt.args ?? {});
      } else if (evt.type === "done") handlers.onDone?.();
      else if (evt.type === "error") {
        handlers.onError?.(new Error(evt.message ?? i18n.t("errors:unknown")));
      }
    }
  }
}

/** Démarre un tour de conversation (flux SSE). `workspace` = nom du dossier associé. */
export async function streamChat(
  message: string,
  threadId = "default",
  project = "",
  workspace = "",
  handlers: StreamHandlers = { onDelta: () => {} },
  signal?: AbortSignal,
  model = "",
  images: string[] = [],
): Promise<void> {
  const res = await apiFetch(`${BASE}/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify({
      message,
      thread_id: threadId,
      project,
      workspace,
      model: model || null,
      images: images.length > 0 ? images : null,
    }),
    signal,
  });
  await consumeSse(res, handlers);
}

/**
 * Reprend un tour interrompu en renvoyant à l'agent le résultat (texte) d'une
 * opération fichier exécutée par le client. Même flux SSE que `streamChat`.
 */
export async function resumeChat(
  result: string,
  threadId = "default",
  project = "",
  handlers: StreamHandlers = { onDelta: () => {} },
  signal?: AbortSignal,
  model = "",
): Promise<void> {
  const res = await apiFetch(`${BASE}/chat/resume`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify({ result, thread_id: threadId, project, model: model || null }),
    signal,
  });
  await consumeSse(res, handlers);
}

// --- Base de connaissances (RAG) --------------------------------------------

export async function ingestFiles(files: File[]): Promise<IngestResult> {
  const form = new FormData();
  for (const file of files) form.append("files", file, file.name);
  const res = await apiFetch(`${BASE}/knowledge/ingest`, {
    method: "POST",
    headers: { ...(await authHeaders()) },
    body: form,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Erreur ingestion : ${res.status} ${detail}`.trim());
  }
  return res.json() as Promise<IngestResult>;
}

export async function listSources(): Promise<KnowledgeSource[]> {
  const res = await apiFetch(`${BASE}/knowledge/sources`, { headers: { ...(await authHeaders()) } });
  if (!res.ok) throw new Error(`Erreur API : ${res.status}`);
  const data = (await res.json()) as Schemas["SourcesList"];
  return data.sources;
}

export async function deleteSource(source: string): Promise<void> {
  const url = `${BASE}/knowledge/sources?source=${encodeURIComponent(source)}`;
  const res = await apiFetch(url, { method: "DELETE", headers: { ...(await authHeaders()) } });
  if (!res.ok && res.status !== 204) {
    throw new Error(`Erreur suppression : ${res.status}`);
  }
}

// --- Mémoire : décisions d'architecture (ADR) -------------------------------

export async function listDecisionProjects(): Promise<DecisionProject[]> {
  const res = await apiFetch(`${BASE}/memory/projects`, { headers: { ...(await authHeaders()) } });
  if (!res.ok) throw new Error(`Erreur API : ${res.status}`);
  const data = (await res.json()) as Schemas["ProjectsList"];
  return data.projects;
}

export async function listDecisions(project: string): Promise<Decision[]> {
  const url = `${BASE}/memory/decisions?project=${encodeURIComponent(project)}`;
  const res = await apiFetch(url, { headers: { ...(await authHeaders()) } });
  if (!res.ok) throw new Error(`Erreur API : ${res.status}`);
  const data = (await res.json()) as Schemas["DecisionsList"];
  return data.decisions;
}
