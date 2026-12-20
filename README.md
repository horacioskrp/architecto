# Architecto

**Architecto** est un agent IA « Software Architect » : il assiste la conception logicielle
(analyse de besoins, choix d'architecture, ADR, diagrammes, revue de code) en s'appuyant sur
une base de connaissances vectorielle (RAG).

La plateforme est **multi-tenant** et prête pour l'entreprise : authentification
Keycloak (OIDC/PKCE), cloisonnement des données par team (tenant), console
d'administration web et ingestion de connaissances (synchrone ou en arrière-plan).

📖 **Documentation** (FR / EN) : [`docs/`](docs/README.md)

## Stack

| Couche          | Technologies                                                                      |
|-----------------|-----------------------------------------------------------------------------------|
| Backend         | FastAPI · uv · Pydantic v2 — architecture vertical-slice par feature             |
| Agent           | LangChain · LangGraph · LangSmith (observabilité)                                |
| Données         | PostgreSQL · pgvector (RAG) · SQLAlchemy · Alembic                               |
| File d'ingestion | arq · Redis (worker d'ingestion asynchrone)                                      |
| Auth            | Keycloak (2 realms : employés `architecto` + admins `architecto-manager`), OIDC/PKCE |
| Desktop         | Electron · React · TypeScript · Vite · React Router · Tailwind · shadcn/ui · MobX |
| Console admin   | React · Vite · Tailwind · Radix UI                                               |
| SDK             | `architecto-sdk` (client Python, conforme au contrat OpenAPI)                    |

## Architecture (monorepo)

```
architecto/
├── backend/            # API + agent LangGraph + worker d'ingestion (arq)
├── frontend/           # app desktop Electron (renderer React/TypeScript)
├── manager/            # console d'administration web + Dockerfile (nginx statique)
├── sdk/python/         # SDK client Python (architecto-sdk)
├── infra/
│   ├── keycloak/       # realms importés + thème de connexion « architecto »
│   └── nginx/          # conf nginx de la Console Manager (SPA)
├── docs/               # documentation FR/EN
└── docker-compose.yml  # db (pgvector) + keycloak (+ db) + redis + backend + worker + manager
```

### Fonctionnalités entreprise

- **Multi-tenant** : chaque *team* (tenant) isole ses connaissances, sa mémoire et ses accès via `org_id`.
- **Authentification & autorisation** : Keycloak 2 realms, mur d'auth sur `chat`/`knowledge`/`memory`, rôle `manager` requis pour l'administration.
- **Console Manager** : gestion des teams (création, édition, activation/désactivation puis suppression), rattachement des utilisateurs et rôles, annuaire Keycloak, journal d'audit append-only, et gestion de la base de connaissances.
- **Ingestion RAG** : par portée (globale ou team), **synchrone** ou **asynchrone** (worker arq + Redis) avec suivi des jobs ; lecture multi-team (union des teams de l'employé).
- **Image de marque** : thème de connexion Keycloak `architecto` (pages login et associées), et Console Manager conteneurisée (nginx) pour le déploiement.

## Démarrage rapide

### 1. Stack complète (Docker)

```bash
cp backend/.env.example backend/.env   # renseigner les clés LLM
docker compose up --build              # db + keycloak + redis + backend + worker (API sur :8000)
```

*(ou en local : `docker compose up -d db redis` puis `cd backend && uv sync && uv run python scripts/init_db.py && uv run uvicorn architecto.main:app --reload`)*

> Par défaut l'API est publiée uniquement sur la loopback (`127.0.0.1:8000`).
> L'authentification Keycloak est activable via `AUTH_ENABLED=true` (sinon repli « dev-admin »).

### 2. App desktop (Electron)

```bash
cd frontend
npm install
npm run dev            # lance l'app Electron (pointe sur http://localhost:8000)
```

### 3. Console Manager (administration)

```bash
cd manager
npm install
npm run dev            # http://localhost:5174
```

Ou conteneurisée (build Vite → nginx), via le profil `manager` de la compose :

```bash
docker compose --profile manager up --build manager   # http://localhost:5174
```

API : http://localhost:8000/docs · Détails : [`manager/README.md`](manager/README.md)

📖 Détails : [`docs/`](docs/README.md) — [Démarrage](docs/fr/getting-started.md) · [Getting started](docs/en/getting-started.md)

## SDK Python

```bash
pip install architecto-sdk    # ou : uv add architecto-sdk
```

Le SDK est maintenu à parité avec l'API (garde-fou de conformité OpenAPI) et accepte un
jeton Bearer OIDC (`token=`). Voir [`sdk/python/README.md`](sdk/python/README.md).

## Contribuer & communauté

- [Guide de contribution](CONTRIBUTING.md) — conventions Gitflow, PR.
- [Code de conduite](CODE_OF_CONDUCT.md) — Contributor Covenant.
- [Politique de sécurité](SECURITY.md) — signaler une vulnérabilité (canal privé).

## Licence

Distribué sous licence **MIT** — voir [`LICENSE`](LICENSE).
