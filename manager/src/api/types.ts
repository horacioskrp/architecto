// DTO du domaine management (miroir des schémas backend `/api/v1/management`).

export interface Org {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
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

// Base de connaissances (ingestion admin).

export interface KnowledgeSource {
  source: string;
  title: string;
  chunk_count: number;
}

export interface IngestResult {
  processed: number;
  skipped_unchanged: number;
  skipped_empty: number;
  chunks: number;
  rejected: string[];
}
