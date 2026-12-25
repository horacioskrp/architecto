# Architecto — Backend

FastAPI + LangGraph + pgvector.

## Prérequis
- Python 3.12+
- [uv](https://docs.astral.sh/uv/)
- Postgres avec pgvector (via `docker compose up -d db` à la racine)

## Installation

```bash
cp .env.example .env      # renseigner OPENAI_API_KEY, LANGSMITH_API_KEY
uv sync
uv run python scripts/init_db.py   # = alembic upgrade head (schéma + pgvector)
uv run uvicorn architecto.main:app --reload
```

## Migrations (Alembic)

Le schéma est versionné par Alembic (`alembic/`). `scripts/init_db.py` applique
simplement `upgrade head`. Sur Windows, lancer via `python -m alembic` (le
Smart App Control peut bloquer l'exe `alembic`).

```bash
uv run python -m alembic upgrade head                    # appliquer
uv run python -m alembic revision --autogenerate -m "…"  # créer une migration
uv run python -m alembic downgrade -1                    # revenir en arrière
uv run python -m alembic current                         # version appliquée
```

> La migration baseline (`0001_baseline`) adopte Alembic sur une base existante :
> elle (re)crée les tables depuis les modèles (`create_all`, idempotent) et
> l'extension `vector`. `upgrade head` fonctionne donc aussi bien sur une base
> vierge que sur une base déjà initialisée par l'ancien `init_db`.

- API : http://localhost:8000
- Docs OpenAPI : http://localhost:8000/docs
- Health : `GET /api/v1/health`
- Chat : `POST /api/v1/chat` — `{ "message": "...", "thread_id": "..." }`

## Arborescence

```
src/architecto/
├── main.py            # app FastAPI + CORS + LangSmith
├── api/v1/            # agrégateur : inclut les routers des features
├── agent/             # orchestration LangGraph : state, prompts, nodes, graph, tools
├── core/              # fondations transverses (aucun métier)
│   ├── config/       # settings par domaine (app, database, llm, embeddings, observability, cors)
│   ├── env/          # résolution + cache du fichier .env
│   ├── db/           # infra connexion : base (DeclarativeBase) + session async
│   └── llm/          # adaptateurs multi-provider (Adapter + Registry)
│       ├── base.py       # ports ChatAdapter / EmbeddingAdapter
│       ├── registry.py   # get_chat_model() / get_embeddings()
│       └── providers/    # anthropic · openai · google · deepseek (imports paresseux)
└── features/          # vertical slices (métier regroupé par feature)
    ├── chat/         # router + schemas
    ├── knowledge/    # models · vectorstore pgvector · tool de recherche (RAG)
    └── health/       # router
```

> **Organisation** : `core/` = fondations transverses (connexion DB, config, LLM),
> `features/` = métier en tranches verticales (chaque feature possède son router,
> ses schémas, ses modèles et ses outils). L'agent est le moteur d'orchestration qui
> agrège les outils exposés par les features.

### Configuration

Tout passe par l'environnement, sans valeur métier en dur. Chaque section a son préfixe :
`APP_`, `DB_`, `LLM_`, `EMBEDDING_`, `LANGSMITH_`, `CORS_` (voir `.env.example`). L'accès se
fait via `settings.<section>.<champ>` (ex. `settings.db.url`, `settings.llm.model`). Les
secrets sont des `SecretStr` et l'URL Postgres est composée à partir de ses composants.

### LLM multi-provider (adaptateur)

Le provider est interchangeable par config, sans toucher au code :

- **chat** : `LLM_PROVIDER` ∈ `anthropic | openai | google | deepseek` (+ `LLM_MODEL`, `LLM_API_KEY`)
- **embeddings** : `EMBEDDING_PROVIDER` ∈ `openai | google` (découplé — Anthropic n'a pas d'embeddings)

Chaque adaptateur importe son intégration LangChain de façon paresseuse : la base installe
`anthropic` (chat par défaut) + `openai` (embeddings). Pour les autres :

```bash
uv add architecto[google]     # ou : uv add langchain-google-genai
uv add architecto[deepseek]   # ou : uv add langchain-deepseek
```

Ajouter un provider = un fichier dans `core/llm/providers/` qui s'enregistre via
`register_chat(...)` / `register_embedding(...)`.

## Espace de travail projet (outils fichier côté client)

L'agent peut lire/écrire/modifier un **dossier de projet** confié par l'utilisateur,
sans que le backend (Docker, potentiellement distant) ne touche jamais le disque :
l'**exécution est déléguée au client Electron**, qui applique chaque opération à une
racine autorisée (voir `frontend/src/main/desktop/workspace.ts`).

**Protocole (interrupt / resume LangGraph).** Les outils fichier (`agent/client_tools.py` :
`list_dir`, `read_file`, `write_file`, `edit_file`, `delete_file`) sont déclarés côté
backend mais leur corps appelle `interrupt({"type":"fs","op":…,"args":…})`. Le `ToolNode`
exécute l'appel → le graphe **se met en pause** (état porté par le checkpointer) :

1. Le flux SSE émet `{"type":"tool_request","op":…,"args":…}` puis clôt le tour.
2. Le client exécute l'opération dans le dossier autorisé (lecture auto / écriture
   approuvée via diff), en respectant les garde-fous (traversée `..`, lien symbolique,
   denylist `.env*`/`.git/`/`node_modules`/clés + denylist configurable + `.gitignore`).
3. Le client `POST /api/v1/chat/resume` `{thread_id, result, project}` → le backend
   reprend via `Command(resume=result)` ; le `ToolMessage` revient à l'agent.

Le champ optionnel `workspace` de `POST /chat` (et `/chat/stream`) transmet le nom du
dossier associé : il injecte un contexte dossier dans le prompt système et active les
outils fichier. Les opérations mutantes (write/edit/delete) sont tracées localement par
le client (journal d'activité consultable dans Paramètres → Espace de travail).

> Aucune migration Alembic : l'état de la boucle outil-fichier est porté par le
> checkpointer LangGraph existant.

## Notes production
- Remplacer `MemorySaver` par `AsyncPostgresSaver` (persistance des threads).
- Streaming SSE via `app.astream_events` pour l'UI.
