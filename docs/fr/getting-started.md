# Démarrage

> 🇬🇧 [English version](../en/getting-started.md)

## Prérequis

- Python 3.12+
- [uv](https://docs.astral.sh/uv/)
- Node.js 18+
- Docker (pour Postgres + pgvector)

## 1. Base de données

Postgres avec pgvector, exposé sur le port hôte **5433** (pour éviter tout conflit
avec un Postgres local sur 5432) :

```bash
docker compose up -d db
```

## 2. Backend

```bash
cd backend
cp .env.example .env        # renseigner les clés (LLM_API_KEY, EMBEDDING_API_KEY…)
uv sync
uv run python scripts/init_db.py     # extension vector + tables
uv run uvicorn architecto.main:app --reload
```

- API : http://localhost:8000
- Docs OpenAPI : http://localhost:8000/docs
- Health : `GET /api/v1/health`

Tester le chat :

```bash
curl -X POST http://localhost:8000/api/v1/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Propose une architecture pour une API de réservation", "thread_id": "demo"}'
```

## 3. App desktop (Electron)

```bash
cd frontend
npm install
npm run dev            # lance l'app Electron
```

L'app **Electron** (client léger) pointe sur le backend en URL absolue
(`http://localhost:8000` par défaut, surchargeable via `VITE_API_BASE_URL`).

Packaging d'un installeur : `npm run build:win` (ou `build:mac` / `build:linux`).

Autres scripts frontend :

```bash
npm test              # tests Vitest
npm run typecheck     # tsc --noEmit
npm run gen:api       # régénère les types API depuis backend/openapi.json
```

Le contrat API est typé depuis l'OpenAPI. Après une modification des schémas
backend, régénérer : `uv run python scripts/dump_openapi.py` (backend) puis
`npm run gen:api` (frontend).

## Providers optionnels

La base installe Anthropic (chat) et OpenAI (embeddings). Pour Gemini ou DeepSeek :

```bash
uv add langchain-google-genai     # Gemini
uv add langchain-deepseek         # DeepSeek
```

Puis changer `LLM_PROVIDER` dans `.env`. Voir [Providers LLM](llm-providers.md).

## Stack en Docker

Le `docker-compose.yml` orchestre la base, Keycloak, Redis, l'API et le worker
(l'app desktop se lance en local) :

```bash
cp backend/.env.example backend/.env   # renseigner les clés LLM (optionnel pour /health)
docker compose up --build              # db + keycloak (+ db) + redis + backend + worker
```

- Backend : http://localhost:8000 — le service `backend` initialise le schéma
  (extension vector + tables) au démarrage.
- Keycloak : http://localhost:8080 (console admin `admin`/`admin`).

Détails des images :

| Service | Image | Notes |
|---------|-------|-------|
| `backend` | multi-stage Python 3.12 + uv, runtime non-root | `backend/Dockerfile` |
| `worker` | idem backend (commande `arq`) | ingestion RAG en arrière-plan |
| `db` | `pgvector/pgvector:pg16` | volume `architecto_pgdata` |
| `redis` | `redis:7-alpine` | broker de la file d'ingestion |
| `keycloak` (+ `keycloak-db`) | `quay.io/keycloak/keycloak:26` | realms + thème `architecto` importés |
| `manager` | build Vite → `nginx:1.27-alpine` | **profil `manager`** (ne démarre pas par défaut) |

En interne au réseau docker, le backend joint la base via `db:5432`
(surcharge `DB_HOST`/`DB_PORT` dans le compose).

### Console Manager conteneurisée

Le service `manager` est sous un **profil dédié** pour ne pas gêner le dev Vite.
Image multi-stage : build Vite puis **nginx** servant la SPA (conf isolée dans
[`infra/nginx/manager.conf`](../../infra/nginx/manager.conf)) :

```bash
docker compose --profile manager up --build manager   # http://localhost:5174
```

Les variables `VITE_*` (URL API, Keycloak, realm…) sont injectées **au build**
via des `build.args` (cf. `manager/Dockerfile` et le service compose).

### Thème de connexion Keycloak

Les pages de login (et associées : mot de passe oublié, OTP…) utilisent le thème
maison **`architecto`** (split-screen, logo). Source et activation :
[`infra/keycloak/README.md`](../../infra/keycloak/README.md).

## Dépannage

| Symptôme | Cause probable | Solution |
|----------|----------------|----------|
| `Intégration manquante pour le provider …` | package du provider non installé | `uv add langchain-<provider>` |
| Connexion DB refusée | conteneur non démarré / mauvais port | `docker compose up -d db`, vérifier `DB_PORT=5433` |
| 401 côté LLM | clé API absente/incorrecte | renseigner `LLM_API_KEY` dans `.env` |
