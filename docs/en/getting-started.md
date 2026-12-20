# Getting started

> 🇫🇷 [Version française](../fr/getting-started.md)

## Prerequisites

- Python 3.12+
- [uv](https://docs.astral.sh/uv/)
- Node.js 18+
- Docker (for Postgres + pgvector)

## 1. Database

Postgres with pgvector, exposed on host port **5433** (to avoid clashing with a
local Postgres on 5432):

```bash
docker compose up -d db
```

## 2. Backend

```bash
cd backend
cp .env.example .env        # fill in keys (LLM_API_KEY, EMBEDDING_API_KEY…)
uv sync
uv run python scripts/init_db.py     # vector extension + tables
uv run uvicorn architecto.main:app --reload
```

- API: http://localhost:8000
- OpenAPI docs: http://localhost:8000/docs
- Health: `GET /api/v1/health`

Test the chat:

```bash
curl -X POST http://localhost:8000/api/v1/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Propose an architecture for a booking API", "thread_id": "demo"}'
```

## 3. Desktop app (Electron)

```bash
cd frontend
npm install
npm run dev            # launches the Electron app
```

The **Electron** app (thin client) targets the backend at an absolute URL
(`http://localhost:8000` by default, overridable via `VITE_API_BASE_URL`).

Package an installer: `npm run build:win` (or `build:mac` / `build:linux`).

Other frontend scripts:

```bash
npm test              # Vitest tests
npm run typecheck     # tsc --noEmit
npm run gen:api       # regenerate API types from backend/openapi.json
```

The API contract is typed from OpenAPI. After changing backend schemas,
regenerate: `uv run python scripts/dump_openapi.py` (backend) then `npm run gen:api`
(frontend).

## Optional providers

The base install ships Anthropic (chat) and OpenAI (embeddings). For Gemini or
DeepSeek:

```bash
uv add langchain-google-genai     # Gemini
uv add langchain-deepseek         # DeepSeek
```

Then change `LLM_PROVIDER` in `.env`. See [LLM providers](llm-providers.md).

## Stack with Docker

The `docker-compose.yml` orchestrates the database, Keycloak, Redis, the API and
the worker (the desktop app runs locally):

```bash
cp backend/.env.example backend/.env   # set LLM keys (optional for /health)
docker compose up --build              # db + keycloak (+ db) + redis + backend + worker
```

- Backend: http://localhost:8000 — the `backend` service initializes the schema
  (vector extension + tables) on startup.
- Keycloak: http://localhost:8080 (admin console `admin`/`admin`).

Image details:

| Service | Image | Notes |
|---------|-------|-------|
| `backend` | multi-stage Python 3.12 + uv, non-root runtime | `backend/Dockerfile` |
| `worker` | same as backend (`arq` command) | background RAG ingestion |
| `db` | `pgvector/pgvector:pg16` | volume `architecto_pgdata` |
| `redis` | `redis:7-alpine` | ingestion queue broker |
| `keycloak` (+ `keycloak-db`) | `quay.io/keycloak/keycloak:26` | realms + `architecto` login theme |
| `manager` | Vite build → `nginx:1.27-alpine` | **`manager` profile** (not started by default) |

Within the docker network the backend reaches the database at `db:5432`
(`DB_HOST`/`DB_PORT` overridden in compose).

### Manager console (containerized)

The `manager` service sits behind a dedicated **profile** so it doesn't interfere
with the Vite dev server. The multi-stage image builds with Vite then serves the
SPA with **nginx** (config isolated in
[`infra/nginx/manager.conf`](../../infra/nginx/manager.conf)):

```bash
docker compose --profile manager up --build manager   # http://localhost:5174
```

The `VITE_*` variables (API URL, Keycloak, realm…) are injected **at build time**
through `build.args` (see `manager/Dockerfile` and the compose service).

### Keycloak login theme

Login pages (and related ones: forgot password, OTP…) use the in-house
**`architecto`** theme (split-screen, logo). Source and activation:
[`infra/keycloak/README.md`](../../infra/keycloak/README.md).

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `Intégration manquante pour le provider …` | provider package not installed | `uv add langchain-<provider>` |
| DB connection refused | container not started / wrong port | `docker compose up -d db`, check `DB_PORT=5433` |
| 401 from the LLM | missing/invalid API key | set `LLM_API_KEY` in `.env` |
