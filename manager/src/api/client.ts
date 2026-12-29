// Client HTTP de l'API management. Attache le Bearer (jeton manager) quand
// l'auth est active ; sinon aucune en-tête (repli dev-admin du backend).
import { getAccessToken } from "@/auth/service";
import { config } from "@/config";
import i18n from "@/i18n";

import type {
  AdminModels,
  AuditEvent,
  Decision,
  Grant,
  IngestionAccepted,
  IngestionJob,
  IngestResult,
  KnowledgeSource,
  KnowledgeSourceDetail,
  Me,
  MembersUsage,
  MemoryProject,
  Org,
  PlatformUsage,
  QuotaSubjectType,
  Role,
  RoleMembers,
  RolesCatalog,
  TeamsUsage,
  UsagePeriod,
  User,
  UserUsage,
} from "./types";

const API_V1 = `${config.apiBaseUrl}/api/v1`;
const BASE = `${API_V1}/management`;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function requestAbs<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), ...(await authHeaders()) },
  });
  if (!res.ok) {
    throw new ApiError(res.status, messageForStatus(res.status));
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  return requestAbs<T>(`${BASE}${path}`, init);
}

function messageForStatus(status: number): string {
  const known = [401, 403, 409, 404, 503, 502];
  if (known.includes(status)) return i18n.t(`apiErrors.${status}`, { ns: "common" });
  return i18n.t("apiErrors.generic", { ns: "common", status });
}

function jsonBody(data: unknown, method = "POST"): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}

// --- Organisations ----------------------------------------------------------

export async function listOrgs(): Promise<Org[]> {
  const data = await request<{ organizations: Org[] }>("/orgs");
  return data.organizations;
}

export function createOrg(
  slug: string,
  name: string,
  description?: string | null,
  color?: string | null,
): Promise<Org> {
  return request<Org>(
    "/orgs",
    jsonBody({ slug, name, description: description || null, color: color || null }),
  );
}

export function updateOrg(
  slug: string,
  changes: { name?: string; description?: string | null; enabled?: boolean; color?: string | null },
): Promise<Org> {
  return request<Org>(`/orgs/${encodeURIComponent(slug)}`, jsonBody(changes, "PATCH"));
}

export function deleteOrg(slug: string): Promise<void> {
  return request<void>(`/orgs/${encodeURIComponent(slug)}`, { method: "DELETE" });
}

// --- Rattachements (grants) -------------------------------------------------

export async function listGrants(orgSlug: string): Promise<Grant[]> {
  const data = await request<{ grants: Grant[] }>(`/orgs/${encodeURIComponent(orgSlug)}/grants`);
  return data.grants;
}

export function grantAccess(orgSlug: string, subjectSub: string, role: string): Promise<Grant> {
  return request<Grant>("/grants", jsonBody({ org_slug: orgSlug, subject_sub: subjectSub, role }));
}

export function revokeGrant(grantId: string): Promise<void> {
  return request<void>(`/grants/${encodeURIComponent(grantId)}`, { method: "DELETE" });
}

// --- Utilisateurs (annuaire Keycloak) ---------------------------------------

export async function listUsers(): Promise<User[]> {
  const data = await request<{ users: User[] }>("/users");
  return data.users;
}

export function inviteUser(username: string, email: string): Promise<User> {
  return request<User>("/users", jsonBody({ username, email }));
}

export function setUserEnabled(userId: string, enabled: boolean): Promise<void> {
  return request<void>(`/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

export function assignRole(userId: string, role: string): Promise<void> {
  return request<void>(`/users/${encodeURIComponent(userId)}/roles`, jsonBody({ role }));
}

// Consommation de tokens LLM d'un utilisateur (total + par jour + par modèle).
export function getUserUsage(userId: string): Promise<UserUsage> {
  return request<UserUsage>(`/users/${encodeURIComponent(userId)}/usage`);
}

// Consommation de tokens de la plateforme sur une période (+ top consommateurs).
export function getPlatformUsage(period: UsagePeriod): Promise<PlatformUsage> {
  return request<PlatformUsage>(`/usage?period=${period}`);
}

// Consommation du mois courant par membre (+ quota mensuel).
export function getMembersUsage(): Promise<MembersUsage> {
  return request<MembersUsage>("/usage/members");
}

// Consommation du mois courant par team (+ quota mensuel).
export function getTeamsUsage(): Promise<TeamsUsage> {
  return request<TeamsUsage>("/usage/teams");
}

// Fixe (nombre) ou retire (null = illimité) le plafond mensuel d'un sujet.
export function setQuota(
  subjectType: QuotaSubjectType,
  subjectId: string,
  limitTokens: number | null,
): Promise<void> {
  return request<void>(
    "/usage/quota",
    jsonBody({ subject_type: subjectType, subject_id: subjectId, limit_tokens: limitTokens }, "PUT"),
  );
}

// --- Modèles LLM (catalogue + configuration) --------------------------------

// Catalogue complet (par provider, configurés ou non) + modèle par défaut.
export function getModels(): Promise<AdminModels> {
  return request<AdminModels>("/models");
}

// Active ou désactive un modèle (catalogue ou custom).
export function setModelEnabled(
  provider: string,
  modelId: string,
  enabled: boolean,
): Promise<void> {
  return request<void>("/models", jsonBody({ provider, model_id: modelId, enabled }, "PUT"));
}

// Ajoute un modèle custom (ID libre) à un provider configuré.
export function addCustomModel(
  provider: string,
  modelId: string,
  label?: string | null,
): Promise<void> {
  return request<void>("/models", jsonBody({ provider, model_id: modelId, label: label || null }));
}

// Retire un modèle custom.
export function removeCustomModel(provider: string, modelId: string): Promise<void> {
  return request<void>(
    `/models/${encodeURIComponent(provider)}/${encodeURIComponent(modelId)}`,
    { method: "DELETE" },
  );
}

// Désigne le modèle par défaut global.
export function setDefaultModel(provider: string, modelId: string): Promise<void> {
  return request<void>("/models/default", jsonBody({ provider, model_id: modelId }, "PUT"));
}

// --- Rôles & permissions ----------------------------------------------------

export function listRoles(): Promise<RolesCatalog> {
  return request<RolesCatalog>("/roles");
}

export function createRole(
  realm: string,
  name: string,
  description?: string | null,
  permissions?: string[],
): Promise<Role> {
  return request<Role>(
    "/roles",
    jsonBody({ realm, name, description: description || null, permissions: permissions ?? null }),
  );
}

// Utilisateurs portant un rôle (compteur + garde-fou de suppression).
export function roleMembers(realm: string, name: string): Promise<RoleMembers> {
  return request<RoleMembers>(
    `/roles/${encodeURIComponent(name)}/members?realm=${encodeURIComponent(realm)}`,
  );
}

export function updateRole(
  realm: string,
  name: string,
  patch: { new_name?: string; description?: string | null; permissions?: string[] },
): Promise<void> {
  return request<void>(`/roles/${encodeURIComponent(name)}`, jsonBody({ ...patch, realm }, "PUT"));
}

export function deleteRole(realm: string, name: string): Promise<void> {
  return request<void>(
    `/roles/${encodeURIComponent(name)}?realm=${encodeURIComponent(realm)}`,
    { method: "DELETE" },
  );
}

// Identité courante : rôles + permissions effectives (gating du front).
export function me(): Promise<Me> {
  return request<Me>("/me");
}

// --- Audit ------------------------------------------------------------------

export async function listAudit(limit = 100): Promise<AuditEvent[]> {
  const data = await request<{ events: AuditEvent[] }>(`/audit?limit=${limit}`);
  return data.events;
}

// --- Base de connaissances (ingestion admin) --------------------------------

export async function listKnowledgeSources(): Promise<KnowledgeSource[]> {
  // Sans scope → toutes les portées (vue admin).
  const data = await request<{ sources: KnowledgeSource[] }>("/knowledge/sources");
  return data.sources;
}

export function getKnowledgeSourceDetail(scope: string, source: string): Promise<KnowledgeSourceDetail> {
  return request<KnowledgeSourceDetail>(
    `/knowledge/sources/detail?scope=${encodeURIComponent(scope)}&source=${encodeURIComponent(source)}`,
  );
}

export function ingestKnowledge(
  scope: string,
  files: File[],
): Promise<IngestResult | IngestionAccepted> {
  const body = new FormData();
  body.append("scope", scope);
  for (const file of files) body.append("files", file);
  // Pas de Content-Type manuel : le navigateur pose le boundary multipart.
  // Réponse : 202 { job_id } (async) ou 200 IngestResult (mode synchrone).
  return request<IngestResult | IngestionAccepted>("/knowledge/ingest", { method: "POST", body });
}

export async function listIngestionJobs(): Promise<IngestionJob[]> {
  const data = await request<{ jobs: IngestionJob[] }>("/knowledge/ingest/jobs");
  return data.jobs;
}

export function editKnowledgeSource(
  scope: string,
  source: string,
  changes: { title?: string; scope?: string },
): Promise<void> {
  return request<void>(
    `/knowledge/sources?scope=${encodeURIComponent(scope)}&source=${encodeURIComponent(source)}`,
    jsonBody(changes, "PATCH"),
  );
}

export function deleteKnowledgeSource(scope: string, source: string): Promise<void> {
  return request<void>(
    `/knowledge/sources?scope=${encodeURIComponent(scope)}&source=${encodeURIComponent(source)}`,
    { method: "DELETE" },
  );
}

// --- Mémoire (projets & décisions d'architecture) ---------------------------
// Note : endpoints sous /api/v1/memory (pas /management).

export async function listProjects(): Promise<MemoryProject[]> {
  const data = await requestAbs<{ projects: MemoryProject[] }>(`${API_V1}/memory/projects`);
  return data.projects;
}

export async function listDecisions(projectSlug: string): Promise<Decision[]> {
  const data = await requestAbs<{ decisions: Decision[] }>(
    `${API_V1}/memory/decisions?project=${encodeURIComponent(projectSlug)}`,
  );
  return data.decisions;
}
