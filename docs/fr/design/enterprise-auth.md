# Design — Authentification & gestion « entreprise » (Keycloak, 2 realms)

> 🇬🇧 [English version](../../en/design/enterprise-auth.md) · Feuille de route : [roadmap](../roadmap.md)

Note de conception du chantier **enterprise-grade**. Objectif : sécuriser l'accès
à Architecto par un **login**, isoler les données **par organisation**, et ajouter
un **espace Manager** pour administrer les utilisateurs qui ont accès.

> **Statut** : proposé (ADR). À valider avant la PR **P0**.

## Contexte

Aujourd'hui l'API **n'est pas authentifiée** : elle est seulement bindée sur la
loopback (`docker-compose.yml`), et l'app Electron l'appelle en direct. Pour un
usage entreprise il faut :

1. Un **login** devant l'UI (plus d'accès anonyme au copilote).
2. Un **cloisonnement** : un utilisateur d'une organisation ne voit jamais les
   données d'une autre (base de connaissances, décisions, threads).
3. Un **espace d'administration** (« Manager ») pour gérer qui a accès, activer /
   désactiver des comptes, attribuer des rôles, et tracer ces actions.

## Décision

- **Keycloak** comme fournisseur d'identité (OIDC), avec **deux realms** isolés :
  - `architecto-corp` → utilisateurs de l'entreprise (population large) ;
  - `architecto-manager` → administrateurs de la plateforme (population restreinte).
- **Deux frontends** : l'app **Electron** (users corpo) et une **console web React**
  séparée (Manager).
- Le backend **valide les JWT des deux issuers** et route selon `iss` + rôle. Il est
  le **seul** à détenir le service-account Keycloak : la console Manager passe
  toujours par `/api/v1/management/*`, jamais par l'Admin API directement.
- Même patron d'architecture que le reste du code : **ports / adaptateurs** +
  **injection au composition root** (comme `ChatAgent` / ARC-1). Le cœur reste
  testable **sans Keycloak**.

### Pourquoi deux realms (et pas un realm à deux clients)

Un realm est une frontière d'isolation complète : utilisateurs, identifiants, clés
de signature, sessions, thèmes de login, fédération. Deux realms donnent :

- une **séparation nette des populations** (quelques admins vs tous les employés) ;
- la possibilité de **fédérer plus tard** le realm corp vers l'AD/LDAP ou l'IdP
  SAML/OIDC du client **sans jamais exposer** les comptes manager ;
- un **rayon d'impact** réduit en cas de compromission d'un côté.

Coût accepté : le backend fait confiance à **deux issuers**, et l'administration des
users corp passe par un **service-account** dédié (moindre privilège).

## Topologie Keycloak

```mermaid
flowchart LR
    EL["App Electron<br/>(utilisateurs corpo)"]
    MW["Console Manager<br/>(React SPA)"]
    BE["Backend FastAPI<br/>/api/v1/*"]
    DB[("Postgres<br/>orgs · grants · audit")]

    subgraph KC["Keycloak"]
        direction TB
        subgraph RM["Realm architecto-manager"]
            MWC["manager-web<br/>public · PKCE"]
        end
        subgraph RC["Realm architecto-corp"]
            CD["architecto-desktop<br/>public · PKCE"]
            CA["architecto-api<br/>bearer-only · aud"]
            SA["architecto-admin-sa<br/>confidential · service account"]
        end
    end

    EL -->|login PKCE| CD
    MW -->|login PKCE| MWC
    EL -->|"Bearer · iss=corp"| BE
    MW -->|"Bearer · iss=manager"| BE
    BE -->|"valide JWT · 2 issuers · aud=architecto-api"| CA
    BE -->|"client_credentials"| SA
    SA -.->|"manage-users (Admin API corp)"| RC
    BE --> DB
```

> Deux populations, deux realms. Les deux frontends ne parlent **jamais** à
> l'Admin API directement : seul le backend détient le service-account
> `architecto-admin-sa` et agit sur le realm corp pour le compte de la console Manager.

### Realm `architecto-manager`

| Client | Type | Usage |
|---|---|---|
| `manager-web` | public, PKCE | SPA console d'administration |

Rôles realm : `platform-admin`, `user-manager`, `auditor`.

### Realm `architecto-corp`

| Client | Type | Usage |
|---|---|---|
| `architecto-desktop` | public, PKCE, redirect loopback | app Electron |
| `architecto-api` | audience (bearer) | cible de validation `aud` |
| `architecto-admin-sa` | confidential, service account | **détenu par le backend** : rôles `realm-management` (`manage-users`, `view-users`, `query-users`) |

Rôles realm : `copilot-user` (accès à l'app), `project-owner` (optionnel).

> Un *audience mapper* ajoute `architecto-api` dans l'`aud` des tokens corp et
> manager, pour que le backend valide l'audience de façon uniforme.

### Thème de connexion

Les deux realms portent le thème de login maison **`architecto`** (`loginTheme`) :
pages de connexion et associées (mot de passe oublié, OTP…) en split-screen,
palette noir, logo Architecto. Source, montage et activation :
[`infra/keycloak/README.md`](../../../infra/keycloak/README.md).

### Fédération (hors périmètre initial)

Décision de départ : **Keycloak seul**. Les users corp sont créés / gérés dans le
realm corp via la console Manager. Le branchement AD/LDAP ou SAML/OIDC du client
sera ajoutable **sans changement backend** (c'est tout l'intérêt du realm dédié).

## Flux d'authentification

### Utilisateur corpo (Electron)

1. L'app ouvre le **navigateur système** sur Keycloak (Authorization Code **+ PKCE**),
   `redirect_uri = http://127.0.0.1:<port>/callback` (serveur loopback éphémère).
2. Au retour, le **main process** échange le code, obtient `access`/`refresh`/`id`
   tokens et les **stocke chiffrés** (`safeStorage`). Le refresh token **ne quitte
   jamais** le main process.
3. Le renderer demande l'access token au main via **IPC** (même canal que la
   persistance des conversations déjà en place) et l'attache en `Bearer`.
4. Sur `401`, refresh silencieux ; si échec → re-login (gate devant le shell).

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant R as Renderer (UI)
    participant M as Main process
    participant NAV as Navigateur système
    participant KC as Keycloak (realm corp)
    participant API as Backend API

    U->>M: Lance l'app (login requis)
    M->>NAV: Ouvre Keycloak (Auth Code + PKCE)
    NAV->>KC: Authentification
    KC-->>NAV: code (redirect loopback /callback)
    NAV-->>M: code
    M->>KC: Échange code + code_verifier (PKCE)
    KC-->>M: access / refresh / id tokens
    M->>M: Stocke chiffré (safeStorage) — refresh ne sort jamais
    R->>M: Demande l'access token (IPC)
    M-->>R: access token
    R->>API: Requête + Authorization: Bearer
    API->>KC: Valide signature / iss / aud (JWKS cachées)
    API-->>R: Réponse
    Note over R,API: 401 → refresh silencieux, sinon re-login
```

### Administrateur (console Manager)

1. SPA React + `keycloak-js` (PKCE) sur le realm **manager**.
2. Les appels vont vers `/api/v1/management/*` en `Bearer`.
3. Le backend vérifie `iss = manager` + rôle requis, puis agit sur Keycloak corp
   **via le service-account** et **journalise** (audit).

```mermaid
sequenceDiagram
    autonumber
    actor A as Administrateur
    participant SPA as Console Manager (keycloak-js)
    participant KC as Keycloak (realm manager)
    participant API as Backend API

    A->>SPA: Ouvre la console
    SPA->>KC: Auth Code + PKCE (realm manager)
    KC-->>SPA: access token (iss=manager, aud=architecto-api)
    SPA->>API: GET /api/v1/management/* + Bearer
    API->>API: Vérifie iss=manager + rôle (user-manager, auditor…)
    API-->>SPA: Données
```

### Invitation d'un utilisateur (service-account)

La console Manager (realm **manager**) crée un utilisateur dans le realm **corp** :
elle ne parle jamais à l'Admin API, c'est le backend qui le fait via le
service-account `architecto-admin-sa`, puis écrit une entrée d'audit.

```mermaid
sequenceDiagram
    autonumber
    participant SPA as Console Manager
    participant API as Backend (/management/users)
    participant ADM as Keycloak Admin API (realm corp)
    participant DB as Audit (append-only)

    SPA->>API: POST /management/users (username, email) + Bearer(manager)
    API->>API: require_manager(user-manager)
    API->>ADM: client_credentials (architecto-admin-sa)
    ADM-->>API: token service-account
    API->>ADM: Crée l'utilisateur dans le realm corp
    ADM-->>API: 201 Created
    API->>DB: record(action="user.invite", actor, target)
    API-->>SPA: 200 → toast « Invitation envoyée »
```

> Mêmes patrons pour les autres actions de gestion, chacune journalisée :
> `user.enable` / `user.disable`, `user.role`, `org.create`, `grant.create`.

## Backend — conception

### Configuration — `core/config/auth.py`

`AuthSettings` (préfixe `AUTH_`), composée dans `settings.py` :

- `enabled` (bool, **désactivable** en dev/tests comme `ratelimit`) ;
- `keycloak_base_url`, `corp_realm`, `manager_realm`, `api_audience` ;
- service-account : `admin_sa_client_id`, `admin_sa_client_secret` (`SecretStr`).

Les URLs **issuer / JWKS** sont **dérivées** des realms (pas de valeur en dur).

### Vérification de token comme **port** (DIP)

```
features/identity/
  ports.py        # Protocol TokenVerifier.verify(token) -> Claims
                  # CurrentUser(sub, email, roles, realm, org_id)
                  # get_token_verifier() (stub qui lève RuntimeError)
  keycloak.py     # KeycloakTokenVerifier : multi-issuer, JWKS cachées (httpx),
                  #   RS256, valide iss / aud / exp / signature
  dependencies.py # require_corp_user, require_manager(*roles)
  __init__.py
```

- Injection au composition root (`main.py`), exactement comme `GraphChatAgent` :
  `app.dependency_overrides[get_token_verifier] = KeycloakTokenVerifier`.
- Dépendances minimales : `pyjwt[crypto]` + `httpx` (déjà là).
- `AUTH_ENABLED=false` → dépendances renvoient un `CurrentUser` de dev → tests
  existants inchangés.

### Protection des routes + cloisonnement multi-tenant

- **P2 (mur d'auth)** : `chat`, `knowledge`, `memory` passent derrière
  `Depends(require_corp_user)` au niveau du routeur. Chaque endpoint corp exige un
  login (`/health` reste ouvert pour les sondes).
- **Cloisonnement données (rattaché à P3)** : `CurrentUser` porte un `org_id`.
  L'`org_id` n'a de source qu'une fois les **organisations** créées (feature
  `management`) : le partitionnement des données est donc livré **avec P3**, pas en
  P2. On ajoutera `org_id` (et `owner_sub` si pertinent) aux données et on
  **filtrera à la couche repository/adapter** via un paramètre de **scope
  obligatoire** (patron `RequireFacilityScope`). Aucune requête ne pourra omettre le
  scope → pas de fuite inter-organisation.

### Feature `management` (cloisonnée, `require_manager`)

```
features/management/
  router.py        # /management/users, /orgs, /grants, /audit
  ports.py         # UserDirectory : list / invite / enable / disable / set_roles
  keycloak_admin.py# adapter Admin REST API (realm corp, via service-account)
  models.py        # Organization, AccessGrant, AuditEvent
  service.py       # orchestration + écriture d'audit systématique
  schemas.py
```

- **Users** : proxy de l'Admin API Keycloak (corp) → inviter, activer / désactiver,
  attribuer `copilot-user`, rattacher à une organisation.
- **Orgs / grants** : tables locales (métadonnées, quotas, entitlements que Keycloak
  ne porte pas).
- **Audit** : table **append-only** ; chaque action de gestion y écrit.

## Modèle de données (nouvelles tables)

- `Organization` : `id`, `slug` (unique), `name`, timestamps.
- `AccessGrant` : `org_id`, `subject_sub` (user Keycloak), `role`/`entitlement`,
  quotas optionnels, timestamps.
- `AuditEvent` (append-only) : `actor_sub`, `action`, `target`, `realm`, `ip`,
  `created_at`.
- Colonne `org_id` ajoutée aux entités cloisonnées (`Project`, sources knowledge,
  threads) — migration + `scripts/init_db.py`.

## Frontend

### Electron (users corpo)

- Flux **PKCE** navigateur système + serveur loopback de callback (`openid-client`).
- **Tokens côté main process** (`safeStorage`), access token exposé au renderer via
  IPC à la demande, refresh silencieux.
- `api/client.ts` : `fetch` wrappé qui injecte `Authorization: Bearer …` et gère le
  `401`. **Login gate** devant le shell applicatif.

### Console Manager (app web React séparée)

- Nouvelle cible Vite `manager/` (React / Vite / Tailwind / shadcn — réutilise les
  composants `ui/`), `keycloak-js` (PKCE) sur le realm manager.
- Écrans : liste users + invitation, activer / désactiver, rôles, organisations,
  journal d'audit. Consomme `/api/v1/management/*`.

## SDK

- Paramètre `token=` (Bearer) sur les clients sync / async.
- `tests/test_openapi_conformance` couvre les nouveaux modèles (garde-fou existant).

## Sécurité — points clés

- Secrets (`admin_sa_client_secret`) en `SecretStr`, jamais logués, jamais renvoyés
  au client (cf. SEC-4).
- Refresh token **hors renderer** (main process chiffré).
- Validation stricte : signature RS256, `iss`, `aud`, `exp`; JWKS cachées avec
  rotation (refetch sur `kid` inconnu).
- Audit **append-only** (on ne désactive jamais le journal de ses propres actions).
- CORS déjà le middleware le plus externe ; l'auth s'applique **après** le rate-limit.
- Service-account au **moindre privilège** (uniquement `realm-management` corp).

## Tests (sans Keycloak)

- `KeycloakTokenVerifier` : JWKS servies par `httpx.MockTransport`, cas iss/aud/exp
  valides et invalides, rotation de `kid`.
- Dépendances `require_corp_user` / `require_manager` : `StaticTokenVerifier` injecté.
- `management` : `UserDirectory` mocké → on teste orchestration + écriture d'audit
  sans appeler Keycloak.
- Cloisonnement : un user de l'org A ne lit pas les données de l'org B.
- Freshness `openapi.json` + conformité SDK.

## Étapes d'implémentation (petits pushes, Gitflow)

| PR | Branche | Contenu | Dépend de |
|----|---------|---------|-----------|
| **P0** | `feature/auth-infra` | Service Keycloak (compose) + 2 realms import + `AuthSettings` | — |
| **P1** | `feature/auth-core` | `features/identity` : port + adapter JWKS + deps (**auth off** par défaut) | P0 |
| **P2** | `feature/auth-tenant-scope` | Mur d'auth : protéger chat/knowledge/memory (login requis) | P1 |
| **P3a** | `feature/management` | Orgs + grants + audit append-only + endpoints `require_manager` | P1 |
| **P3b** | `feature/management-users` | `UserDirectory` (Admin API Keycloak via SA) + endpoints users | P3a |
| **P3c** | `feature/auth-data-scope` | Cloisonnement `org_id` : feature **memory** (modèle + stores + outils + agent) | P3a |
| **P3c-2** | `feature/auth-data-scope-kb` | Cloisonnement `org_id` : feature **knowledge** (mêmes patrons) | P3c |
| **P4** | `feature/electron-login` | Login gate PKCE + Bearer sur `client.ts` | P1 |
| **P5** | `feature/manager-console` | App web Manager (React) | P3 |
| **P6** | `feature/auth-docs-sdk` | SDK `token=` + docs fr/en + maj roadmap | P2/P3 |

## Points d'attention

- Nouvelles tables + colonne `org_id` → relancer `scripts/init_db.py` en dev.
- Realm import **idempotent** (import au démarrage du conteneur Keycloak).
- Audience mapper indispensable sinon `aud` absent → 401.
- Prévoir un **mode dev** (`AUTH_ENABLED=false`) pour ne pas bloquer le workflow local.

## Décisions actées (ce document)

- **2 realms** Keycloak (corp + manager). ✅
- Console Manager = **app web React séparée**. ✅
- Identités corpo **gérées dans Keycloak** pour l'instant (fédération différée). ✅
- Démarrage : **ADR d'abord** (ce document), puis P0. 🟦
