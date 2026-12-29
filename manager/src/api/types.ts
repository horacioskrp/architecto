// DTO du domaine management (miroir des schémas backend `/api/v1/management`).

export interface Org {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  enabled: boolean;
  color: string | null; // couleur d'identité (hex #RRGGBB) ; null = non définie (ancienne team)
}

export interface Grant {
  id: string;
  org_slug: string;
  subject_sub: string;
  role: string;
}

export interface User {
  id: string;
  username: string;
  email: string | null;
  enabled: boolean;
  roles: string[];
  created_at: string | null;
}

export interface AuditEvent {
  id: string;
  actor_sub: string;
  action: string;
  target: string;
  realm: string;
  detail: string;
  created_at: string;
}

// Rôles & permissions (groupés par realm).

export interface Permission {
  key: string;
  label: string;
}

export interface Role {
  realm: string;
  name: string;
  description: string;
  permissions: Permission[];
  source: "builtin" | "keycloak";
  editable: boolean; // renommer / éditer (nom+description) + supprimer (rôles personnalisés)
  permissions_editable: boolean; // ajouter / retirer des permissions (perso. + builtin)
}

export interface RealmRoles {
  realm: string;
  label: string;
  managed: boolean; // création/suppression possibles via l'API ?
  roles: Role[];
}

// Utilisateurs portant un rôle (compteur + garde-fou de suppression).
export interface RoleMembers {
  realm: string;
  name: string;
  available: boolean; // l'annuaire du realm est-il interrogeable ?
  count: number;
  users: User[];
}

// Une ressource de l'app et ses actions (permissions) attribuables.
export interface Resource {
  key: string;
  label: string;
  realm: string;
  actions: Permission[];
}

export interface RolesCatalog {
  realms: RealmRoles[];
  catalog: Permission[]; // permissions attribuables, à plat (compat)
  resources: Resource[]; // catalogue groupé par ressource et par realm
}

// Identité courante résolue (GET /management/me) : rôles + permissions effectives.
export interface Me {
  sub: string;
  realm: string;
  roles: string[];
  permissions: string[];
}

// Consommation de tokens LLM (GET /management/users/{id}/usage).

export interface UsageBucket {
  key: string; // date ISO "YYYY-MM-DD" (par jour) ou nom de modèle (par modèle)
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  calls: number;
}

export interface UserUsage {
  user_id: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  calls: number;
  by_day: UsageBucket[];
  by_model: UsageBucket[];
}

// Consommation plateforme (GET /management/usage?period=day|week|month).

export type UsagePeriod = "day" | "week" | "month";

export interface UserUsageTotal {
  user_id: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  calls: number;
}

export interface PlatformUsage {
  period: UsagePeriod;
  granularity: "hour" | "day";
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  calls: number;
  by_time: UsageBucket[];
  by_model: UsageBucket[];
  top_users: UserUsageTotal[];
}

// Usage mensuel + quota d'un sujet (membre ou team). `limit_tokens=null` = illimité.
// `subject_id` = `user_sub` (membre) ou `org_id` (team, rapproché d'une Org par slug).

export type QuotaSubjectType = "user" | "team";

export interface SubjectUsage {
  subject_id: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  calls: number;
  limit_tokens: number | null;
}

export interface MembersUsage {
  period: "month";
  members: SubjectUsage[];
}

export interface TeamsUsage {
  period: "month";
  teams: SubjectUsage[];
}

// Realms connus (doit matcher le backend).
export const MANAGER_REALM = "architecto-manager";
export const CORP_REALM = "architecto-corp";

// Base de connaissances (ingestion admin).

export interface KnowledgeSource {
  source: string;
  title: string;
  chunk_count: number;
  scope: string; // "__all__" = entreprise, sinon slug de team
  ingested_by: string | null;
  updated_at: string | null;
}

export interface KnowledgeChunk {
  index: number;
  text: string;
}

export interface KnowledgeSourceDetail {
  source: string;
  title: string;
  scope: string;
  chunk_count: number;
  content_hash: string;
  ingested_by: string | null;
  created_at: string | null;
  updated_at: string | null;
  chunks: KnowledgeChunk[];
}

export interface IngestResult {
  processed: number;
  skipped_unchanged: number;
  skipped_empty: number;
  chunks: number;
  rejected: string[];
}

// Réponse 202 quand l'ingestion part en arrière-plan.
export interface IngestionAccepted {
  job_id: number;
  status: string;
}

export type IngestionJobStatus = "pending" | "running" | "succeeded" | "failed";

export interface IngestionJob {
  id: number;
  scope: string;
  status: IngestionJobStatus;
  created_by: string | null;
  files: number;
  processed: number;
  skipped_unchanged: number;
  skipped_empty: number;
  chunks: number;
  rejected: string[];
  error: string | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

// true si la réponse d'ingestion est un job asynchrone (202).
export function isAccepted(r: IngestResult | IngestionAccepted): r is IngestionAccepted {
  return (r as IngestionAccepted).job_id !== undefined;
}

// Portée partagée (entreprise). Doit matcher backend GLOBAL_SCOPE.
export const GLOBAL_SCOPE = "__all__";

// --- Mémoire (projets & décisions d'architecture / ADR) ---------------------

export interface MemoryProject {
  slug: string;
  name: string;
  decision_count: number;
}

export interface Decision {
  id: string;
  title: string;
  status: string;
  context: string;
  decision: string;
  consequences: string;
}

// --- Modèles LLM (catalogue + configuration) --------------------------------

export interface ModelItem {
  provider: string;
  model_id: string;
  label: string;
  enabled: boolean;
  is_default: boolean;
  custom: boolean;
  free: boolean;
}

export interface ProviderGroup {
  provider: string;
  label: string;
  configured: boolean;
  models: ModelItem[];
}

export interface AdminModels {
  providers: ProviderGroup[];
  default: string | null;
}
