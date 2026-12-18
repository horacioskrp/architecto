# Design — RAG ingestion

> 🇫🇷 [Version française](../../fr/design/rag-ingestion.md) · Roadmap: [roadmap](../roadmap.md)

Design note for `feature/rag-ingestion`. The pgvector store is empty, so
`search_knowledge_base` returns nothing. This feature builds the pipeline that
populates it.

## Decisions

- **Interface**: CLI script first (`scripts/ingest.py`). API endpoint later.
- **Idempotence**: *delete-by-source* — each source is tracked in the `Document`
  table (hash + chunk count); its old chunks are deleted before re-inserting.
  Idempotent per file, handles shrinking files.
- **Formats**: `.md`, `.txt`, `.pdf`.

## Layout

```
features/knowledge/
├── models.py            # Document (extended)
├── vectorstore.py       # get_vectorstore (existing)
├── tools.py             # search_knowledge_base (existing)
└── ingestion/
    ├── loaders.py       # per-extension reading (.md/.txt/.pdf) -> text + title
    ├── chunking.py      # split -> chunks (content + metadata)
    └── ingestor.py      # orchestration: load -> chunk -> upsert -> track Document
backend/scripts/ingest.py   # CLI
```

## `Document` model (extended)

Acts as a registry of ingested sources (audit + idempotence):

| Field | Purpose |
|-------|---------|
| `source` | Path/URL, **key** of a source |
| `title` | Title (Markdown H1 or file name) |
| `content_hash` | Content hash → detects unchanged files |
| `chunk_count` | Number of chunks → lets us delete old ones |
| `created_at` / `updated_at` | Audit |

## Idempotence (delete-by-source)

**Deterministic** chunk IDs: `f"{sha1(source)}:{i}"`.

1. Compute the file hash.
2. `Document` exists and `content_hash` unchanged → **skip** (incremental re-ingest).
3. `Document` exists and content changed → **delete** ids `range(chunk_count)`,
   re-insert, update `Document`.
4. New source → insert + create `Document`.

`--reset` → wipe the pgvector collection and the `documents` table before ingesting.

## Chunking & metadata

`RecursiveCharacterTextSplitter` (default `chunk_size=1000`, `overlap=150`).
Each chunk carries: `source`, `title`, `chunk_index`, `content_hash`.
→ **prepares `rag-citations`** (answers will be able to cite `source`/`title`).

## Embeddings & upsert

`get_vectorstore().add_texts(texts, metadatas, ids)` via the existing adapter
(configurable openai/google provider), batched.

## CLI

```bash
uv run python scripts/ingest.py <file|dir> [--reset] [--chunk-size N] [--chunk-overlap N]
```

Summary output: files processed / skipped, chunks created, duration.

## Admin ingestion (Manager console)

Beyond CLI ingestion and the corp endpoint (`/knowledge/ingest`, scope = the
user's own org), a **platform admin** feeds the knowledge base on behalf of
employees via `/management/knowledge/*` (`require_manager` roles).

**Scope model** (`org_id` = pgvector partition key):

| Requested scope | Effective `org_id` | Who reads it |
|-----------------|--------------------|--------------|
| `global` | `GLOBAL_SCOPE` (`__all__`) | **all** corp users |
| `<team-slug>` | the slug (existing team, else 404) | employees whose org = that slug |

On **read** (`search_knowledge_base`), an employee queries
`{"org_id": {"$in": [their_org, GLOBAL_SCOPE, ...their teams]}}`: their
organization, the shared company KB **and all their teams** (an employee may
belong to several teams). `GLOBAL_SCOPE`'s `__` prefix is reserved (cannot collide
with a slug) → no collision possible.

**Multi-team read scopes**: the server composes the list in `chat` —
`identity.knowledge_read_scopes(user, resolver)` = `[org_scope, GLOBAL_SCOPE,
*teams]` deduplicated, where teams come from the `MembershipResolver` port
(`SqlMembershipResolver` over `access_grants`, injected at the composition root).
The list travels in `config.configurable["knowledge_scopes"]` (like `org_id`),
down to the tool; off the chat path (CLI, tests) the tool falls back to
`[org, global]`. **Writes** (ingestion, memory) keep the single `org_scope` — only
RAG read is widened.

**Endpoints** (all `require_manager`, always audited):

- `POST /management/knowledge/ingest` — multipart (`files` + `scope`), reuses the
  corp `Ingestor`, records the author (`Document.ingested_by = user.sub`), audit
  `knowledge.ingest`.
- `GET /management/knowledge/sources` — **all scopes** (admin view); each source
  carries its `scope`, `ingested_by` and date. `?scope=` filters one scope.
- `GET /management/knowledge/sources/detail?scope=&source=` — metadata + indexed
  **chunk text** (via `PGVectorIndex.fetch` → `get_by_ids`).
- `PATCH /management/knowledge/sources?scope=&source=` — edit a source: new
  **title** and/or **move scope**. A move re-indexes the chunks (new ids derived
  from the target scope, see `chunk_id`); 409 if a same-named source already
  exists in the target scope. Audit `knowledge.update`.
- `DELETE /management/knowledge/sources?scope=&source=` — purge source + chunks,
  audit `knowledge.delete`.

The Manager console (**Knowledge** page) lists all scopes with a scope badge, the
author and the date, a scope filter, and the **View** (metadata only), **Edit**
(title + scope) and **Delete** actions. The scope selector lives in the ingestion
drawer (with its explanatory text). The chunk count is clickable → a **modal**
that steps through the chunks one at a time (Previous/Next + arrow keys).

> **Shipped**: multi-team read (union of slugs via `AccessGrant`) is in place —
> see "Multi-team read scopes" above.

## Asynchronous ingestion (arq worker)

Embedding (CPU-bound, fastembed) made `POST /ingest` blocking. By default
(`KNOWLEDGE_ASYNC_INGEST=true`) the work runs in the **background**:

```
POST /ingest ─stage bytes→ Postgres (ingestion_jobs + ingestion_job_files)
     └─enqueue(job_id)→ Redis → arq worker (dedicated container)
                               load → chunk → embed → pgvector → update job
GET /ingest/jobs[/{id}] ← console polling (status badge)
```

- **`POST …/ingest`** checks count/size, stages the bytes, creates a `pending`
  job, enqueues `run_ingestion(job_id)`, returns **`202 {job_id}`** (audit
  `knowledge.ingest` on enqueue). `org_id` is already resolved at creation.
- **Worker** (`worker.py`, `arq …WorkerSettings`): `running` → loads the staged
  files (all heavy work here), ingests via the existing `Ingestor`, fills the
  counters, `succeeded|failed`, purges the bytes. Embedding runs in a thread
  (`asyncio.to_thread`) to keep the worker responsive; jobs left `running` after
  a crash are reset to `failed` on startup.
- **Status**: `GET …/ingest/jobs` (all scopes) + `/ingest/jobs/{id}`.
- **Synchronous fallback** (`KNOWLEDGE_ASYNC_INGEST=false`): inline ingestion,
  `200` with the summary — used by tests/CI (no Redis needed).
- **Infra**: compose services `redis` + `worker` (same backend image);
  `QueueSettings` (`QUEUE_REDIS_URL`). The queue (`queue.py`) opens the Redis
  pool lazily (no connection in sync mode).

In the Manager, uploads no longer block: a "Recent ingestions" section tracks
jobs (polling ~2 s) and reloads the sources when done.

## Tests (no database)

- **chunking**: text → chunks + expected metadata (pure).
- **ingestor**: **mocked** embeddings + **mocked** vectorstore + mocked `Document`
  repo → asserts `add_texts` (deterministic ids + metadata) and idempotence
  (2nd unchanged pass = skip; changed = delete then insert).

## Watch-outs

- `pypdf` added to backend deps → `uv.lock` regenerated.
- Columns added to `Document`: in dev re-run `scripts/init_db.py` (create_all on a
  fresh DB); no Alembic migration yet.
- PDF: handle empty pages / scanned PDFs without text (skip + warning).

## Implementation steps (small pushes)

1. ✅ Design note (this document)
2. ✅ Extended `Document` + `init_db`
3. ✅ Loaders (`.md`/`.txt`/`.pdf`) + `pypdf` dependency + test
4. ✅ Chunking + metadata + test
5. ✅ Ingestor (idempotence) + test (mocks)
6. ✅ CLI `scripts/ingest.py`
7. 🟦 PR to `develop`
