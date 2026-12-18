# Design — Ingestion RAG

> 🇬🇧 [English version](../../en/design/rag-ingestion.md) · Feuille de route : [roadmap](../roadmap.md)

Note de conception de `feature/rag-ingestion`. La base pgvector est vide : l'outil
`search_knowledge_base` ne renvoie donc rien. Cette feature met en place le pipeline
qui l'alimente.

## Décisions

- **Interface** : script CLI d'abord (`scripts/ingest.py`). Endpoint API plus tard.
- **Idempotence** : *delete-by-source* — on trace chaque source dans la table
  `Document` (hash + nombre de chunks), on supprime ses anciens chunks avant de
  réinsérer. Idempotent par fichier, gère les fichiers rétrécis.
- **Formats** : `.md`, `.txt`, `.pdf`.

## Arborescence

```
features/knowledge/
├── models.py            # Document (étendu)
├── vectorstore.py       # get_vectorstore (existant)
├── tools.py             # search_knowledge_base (existant)
└── ingestion/
    ├── loaders.py       # lecture par extension (.md/.txt/.pdf) -> texte + titre
    ├── chunking.py      # découpe -> chunks (contenu + métadonnées)
    └── ingestor.py      # orchestration : load -> chunk -> upsert -> trace Document
backend/scripts/ingest.py   # CLI
```

## Modèle `Document` (étendu)

Sert de registre des sources ingérées (audit + idempotence) :

| Champ | Rôle |
|-------|------|
| `source` | Chemin/URL, **clé** d'une source |
| `title` | Titre (H1 Markdown ou nom de fichier) |
| `content_hash` | Hash du contenu → détecte l'inchangé |
| `chunk_count` | Nombre de chunks → permet de supprimer les anciens |
| `created_at` / `updated_at` | Audit |

## Idempotence (delete-by-source)

IDs de chunks **déterministes** : `f"{sha1(source)}:{i}"`.

1. Calculer le hash du fichier.
2. `Document` existe et `content_hash` identique → **skip** (ré-ingestion incrémentale).
3. `Document` existe et contenu changé → **supprimer** les ids `range(chunk_count)`,
   réinsérer, mettre à jour `Document`.
4. Source nouvelle → insérer + créer `Document`.

`--reset` → purge de la collection pgvector et de la table `documents` avant ingestion.

## Chunking & métadonnées

`RecursiveCharacterTextSplitter` (défaut `chunk_size=1000`, `overlap=150`).
Chaque chunk porte : `source`, `title`, `chunk_index`, `content_hash`.
→ **prépare la feature `rag-citations`** (les réponses pourront citer `source`/`title`).

## Embeddings & upsert

`get_vectorstore().add_texts(texts, metadatas, ids)` via l'adaptateur existant
(provider configurable openai/google), en batch.

## Interface CLI

```bash
uv run python scripts/ingest.py <fichier|dossier> [--reset] [--chunk-size N] [--chunk-overlap N]
```

Sortie récapitulative : fichiers traités / ignorés, chunks créés, durée.

## Ingestion admin (console Manager)

En plus de l'ingestion CLI et de l'endpoint corp (`/knowledge/ingest`, scope =
l'org de l'utilisateur), un **administrateur de plateforme** alimente la base pour
le compte des employés via `/management/knowledge/*` (rôles `require_manager`).

**Modèle de scopes** (`org_id` = clé de cloisonnement pgvector) :

| Scope demandé | `org_id` effectif | Qui le lit |
|---------------|-------------------|------------|
| `global` | `GLOBAL_SCOPE` (`__all__`) | **tous** les utilisateurs corp |
| `<slug-team>` | le slug (team existante, sinon 404) | les employés dont l'org = ce slug |

À la **lecture** (`search_knowledge_base`), un employé interroge
`{"org_id": {"$in": [son_org, GLOBAL_SCOPE, ...ses teams]}}` : son organisation,
la KB entreprise partagée **et toutes ses teams** (un employé peut appartenir à
plusieurs teams). Le préfixe `__` de `GLOBAL_SCOPE` est réservé (incompatible
avec un slug) → aucune collision possible.

**Scopes de lecture multi-team** : le serveur compose la liste côté `chat` —
`identity.knowledge_read_scopes(user, resolver)` = `[org_scope, GLOBAL_SCOPE,
*teams]` dédupliqué, où les teams viennent du port `MembershipResolver`
(`SqlMembershipResolver` sur `access_grants`, injecté au composition root). La
liste voyage dans `config.configurable["knowledge_scopes"]` (comme `org_id`),
jusqu'à l'outil ; hors chemin chat (CLI, tests) l'outil retombe sur
`[org, global]`. Les **écritures** (ingestion, mémoire) gardent le seul
`org_scope` — seule la lecture RAG est élargie.

**Endpoints** (tous `require_manager`, audit systématique) :

- `POST /management/knowledge/ingest` — multipart (`files` + `scope`), réutilise
  l'`Ingestor` corp, trace l'auteur (`Document.ingested_by = user.sub`), audit
  `knowledge.ingest`.
- `GET /management/knowledge/sources` — **toutes les portées** (vue admin) ; chaque
  source porte sa `scope`, son `ingested_by` et sa date. `?scope=` filtre une portée.
- `GET /management/knowledge/sources/detail?scope=&source=` — métadonnées + **texte
  des chunks** indexés (via `PGVectorIndex.fetch` → `get_by_ids`).
- `PATCH /management/knowledge/sources?scope=&source=` — édite une source :
  nouveau **titre** et/ou **déplacement de portée**. Le déplacement réindexe les
  chunks (nouveaux ids dérivés de la portée cible, cf. `chunk_id`) ; 409 si une
  source de même nom existe déjà dans la portée cible. Audit `knowledge.update`.
- `DELETE /management/knowledge/sources?scope=&source=` — purge source + chunks,
  audit `knowledge.delete`.

La console Manager (page **Connaissances**) liste toutes les portées avec un badge
de portée, l'auteur et la date, un filtre par portée, et les actions **Afficher**
(métadonnées seules), **Éditer** (titre + portée) et **Supprimer**. Le sélecteur
de portée est dans le tiroir d'ingestion (avec son texte explicatif). Le compteur
de chunks est cliquable → **modal** qui parcourt les chunks un par un
(Précédent/Suivant + flèches clavier).

> **Livré** : la lecture multi-team (union des slugs via `AccessGrant`) est en
> place — voir « Scopes de lecture multi-team » ci-dessus.

## Ingestion asynchrone (worker arq)

L'embedding (CPU-bound, fastembed) rendait `POST /ingest` bloquant. Par défaut
(`KNOWLEDGE_ASYNC_INGEST=true`) le traitement part en **arrière-plan** :

```
POST /ingest ─stage bytes→ Postgres (ingestion_jobs + ingestion_job_files)
     └─enqueue(job_id)→ Redis → worker arq (conteneur dédié)
                               load → chunk → embed → pgvector → MAJ du job
GET /ingest/jobs[/{id}] ← polling console (badge d'état)
```

- **`POST …/ingest`** valide le nombre/la taille, stage les octets, crée un job
  `pending`, enfile `run_ingestion(job_id)`, répond **`202 {job_id}`** (audit
  `knowledge.ingest` à l'enfilement). `org_id` est déjà résolu à la création.
- **Worker** (`worker.py`, `arq …WorkerSettings`) : `running` → charge les
  fichiers stagés (tout le travail lourd ici), ingère via l'`Ingestor` existant,
  renseigne les compteurs, `succeeded|failed`, purge les octets. L'embedding
  tourne dans un thread (`asyncio.to_thread`) pour garder le worker réactif ;
  les jobs restés `running` (crash) sont repassés `failed` au démarrage.
- **Statut** : `GET …/ingest/jobs` (toutes portées) + `/ingest/jobs/{id}`.
- **Repli synchrone** (`KNOWLEDGE_ASYNC_INGEST=false`) : ingestion inline, `200`
  avec le bilan — utilisé par les tests/CI (aucun Redis requis).
- **Infra** : services compose `redis` + `worker` (même image backend) ; section
  `QueueSettings` (`QUEUE_REDIS_URL`). La file (`queue.py`) ouvre le pool Redis
  paresseusement (aucune connexion en mode synchrone).

Côté Manager, l'upload n'attend plus : une section « Ingestions récentes » suit
les jobs (polling ~2 s) et recharge les sources à la fin.

## Tests (sans base de données)

- **chunking** : texte → chunks + métadonnées attendues (pur).
- **ingestor** : embeddings **mockés** + vectorstore **mocké** + repo `Document` mocké →
  vérifie `add_texts` (ids déterministes + métadonnées) et l'idempotence
  (2ᵉ passage inchangé = skip ; modifié = delete puis insert).

## Points d'attention

- `pypdf` ajouté aux dépendances backend → `uv.lock` régénéré.
- Colonnes ajoutées à `Document` : en dev on relance `scripts/init_db.py` (create_all
  sur base fraîche) ; pas de migration Alembic pour l'instant.
- PDF : gérer proprement les pages vides / PDF scannés sans texte (skip + warning).

## Étapes d'implémentation (petits pushes)

1. ✅ Note de design (ce document)
2. ✅ `Document` étendu + `init_db`
3. ✅ Loaders (`.md`/`.txt`/`.pdf`) + dépendance `pypdf` + test
4. ✅ Chunking + métadonnées + test
5. ✅ Ingestor (idempotence) + test (mocks)
6. ✅ CLI `scripts/ingest.py`
7. 🟦 PR vers `develop`
