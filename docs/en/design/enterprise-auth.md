# Design — Enterprise authentication & management (Keycloak, 2 realms)

> 🇫🇷 [Version française](../../fr/design/enterprise-auth.md) · Roadmap: [roadmap](../roadmap.md)

Design note for the **enterprise-grade** workstream. Goal: gate access to Architecto
behind a **login**, isolate data **per organization**, and add a **Manager** space to
administer who has access.

> **Status**: proposed (ADR). To validate before PR **P0**.

## Context

Today the API is **unauthenticated**: it is only bound to loopback
(`docker-compose.yml`), and the Electron app calls it directly. Enterprise use needs:

1. A **login** in front of the UI (no more anonymous access to the copilot).
2. **Tenant isolation**: a user from one organization never sees another's data
   (knowledge base, decisions, threads).
3. An **administration space** ("Manager") to manage who has access, enable/disable
   accounts, assign roles, and audit those actions.

## Decision

- **Keycloak** as the identity provider (OIDC), with **two isolated realms**:
  - `architecto-corp` → enterprise users (large population);
  - `architecto-manager` → platform administrators (small population).
- **Two frontends**: the **Electron** app (corp users) and a separate **React web
  console** (Manager).
- The backend **validates JWTs from both issuers** and routes by `iss` + role. It is
  the **sole** holder of the Keycloak service account: the Manager console always
  goes through `/api/v1/management/*`, never the Admin API directly.
- Same architectural pattern as the rest of the code: **ports / adapters** +
  **composition-root injection** (like `ChatAgent` / ARC-1). The core stays testable
  **without Keycloak**.

### Why two realms (not one realm with two clients)

A realm is a full isolation boundary: users, credentials, signing keys, sessions,
login themes, federation. Two realms give:

- a **clean separation of populations** (a few admins vs all employees);
- the ability to **federate later** the corp realm to the client's AD/LDAP or
  SAML/OIDC IdP **without ever exposing** the manager accounts;
- a reduced **blast radius** if one side is compromised.

Accepted cost: the backend trusts **two issuers**, and administering corp users goes
through a dedicated **service account** (least privilege).

## Keycloak topology

```mermaid
flowchart LR
    EL["Electron app<br/>(corp users)"]
    MW["Manager console<br/>(React SPA)"]
    BE["FastAPI backend<br/>/api/v1/*"]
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
    BE -->|"validate JWT · 2 issuers · aud=architecto-api"| CA
    BE -->|"client_credentials"| SA
    SA -.->|"manage-users (corp Admin API)"| RC
    BE --> DB
```

> Two populations, two realms. Neither frontend talks to the Admin API directly:
> only the backend holds the `architecto-admin-sa` service account and acts on the
> corp realm on behalf of the Manager console.

### Realm `architecto-manager`

| Client | Type | Purpose |
|---|---|---|
| `manager-web` | public, PKCE | admin console SPA |

Realm roles: `platform-admin`, `user-manager`, `auditor`.

### Realm `architecto-corp`

| Client | Type | Purpose |
|---|---|---|
| `architecto-desktop` | public, PKCE, loopback redirect | Electron app |
| `architecto-api` | audience (bearer) | `aud` validation target |
| `architecto-admin-sa` | confidential, service account | **held by the backend**: `realm-management` roles (`manage-users`, `view-users`, `query-users`) |

Realm roles: `copilot-user` (app access), `project-owner` (optional).

> An *audience mapper* adds `architecto-api` to the `aud` of corp and manager tokens,
> so the backend validates audience uniformly.

### Login theme

Both realms carry the in-house **`architecto`** login theme (`loginTheme`): login
and related pages (forgot password, OTP…) rendered split-screen, black palette,
Architecto logo. Source, mount and activation:
[`infra/keycloak/README.md`](../../../infra/keycloak/README.md).

### Federation (out of initial scope)

Starting decision: **Keycloak only**. Corp users are created/managed in the corp
realm via the Manager console. Wiring the client's AD/LDAP or SAML/OIDC can be added
**without backend changes** (the whole point of the dedicated realm).

## Authentication flows

### Corp user (Electron)

1. The app opens the **system browser** on Keycloak (Authorization Code **+ PKCE**),
   `redirect_uri = http://127.0.0.1:<port>/callback` (ephemeral loopback server).
2. On return, the **main process** exchanges the code, gets `access`/`refresh`/`id`
   tokens and stores them **encrypted** (`safeStorage`). The refresh token **never
   leaves** the main process.
3. The renderer requests the access token from main over **IPC** (same channel as the
   already-present conversation persistence) and attaches it as `Bearer`.
4. On `401`, silent refresh; on failure → re-login (gate before the shell).

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant R as Renderer (UI)
    participant M as Main process
    participant NAV as System browser
    participant KC as Keycloak (corp realm)
    participant API as Backend API

    U->>M: Launch app (login required)
    M->>NAV: Open Keycloak (Auth Code + PKCE)
    NAV->>KC: Authenticate
    KC-->>NAV: code (redirect loopback /callback)
    NAV-->>M: code
    M->>KC: Exchange code + code_verifier (PKCE)
    KC-->>M: access / refresh / id tokens
    M->>M: Store encrypted (safeStorage) — refresh never leaves
    R->>M: Request access token (IPC)
    M-->>R: access token
    R->>API: Request + Authorization: Bearer
    API->>KC: Validate signature / iss / aud (cached JWKS)
    API-->>R: Response
    Note over R,API: 401 → silent refresh, else re-login
```

### Administrator (Manager console)

1. React SPA + `keycloak-js` (PKCE) on the **manager** realm.
2. Calls go to `/api/v1/management/*` as `Bearer`.
3. The backend verifies `iss = manager` + required role, then acts on the corp realm
   **via the service account** and **writes an audit** record.

```mermaid
sequenceDiagram
    autonumber
    actor A as Administrator
    participant SPA as Manager console (keycloak-js)
    participant KC as Keycloak (manager realm)
    participant API as Backend API

    A->>SPA: Open the console
    SPA->>KC: Auth Code + PKCE (manager realm)
    KC-->>SPA: access token (iss=manager, aud=architecto-api)
    SPA->>API: GET /api/v1/management/* + Bearer
    API->>API: Verify iss=manager + role (user-manager, auditor…)
    API-->>SPA: Data
```

### User invitation (service account)

The Manager console (**manager** realm) creates a user in the **corp** realm: it
never talks to the Admin API — the backend does, via the `architecto-admin-sa`
service account, then writes an audit record.

```mermaid
sequenceDiagram
    autonumber
    participant SPA as Manager console
    participant API as Backend (/management/users)
    participant ADM as Keycloak Admin API (corp realm)
    participant DB as Audit (append-only)

    SPA->>API: POST /management/users (username, email) + Bearer(manager)
    API->>API: require_manager(user-manager)
    API->>ADM: client_credentials (architecto-admin-sa)
    ADM-->>API: service-account token
    API->>ADM: Create user in the corp realm
    ADM-->>API: 201 Created
    API->>DB: record(action="user.invite", actor, target)
    API-->>SPA: 200 → toast “Invitation sent”
```

> Same pattern for the other management actions, each one audited:
> `user.enable` / `user.disable`, `user.role`, `org.create`, `grant.create`.

## Backend design

### Configuration — `core/config/auth.py`

`AuthSettings` (prefix `AUTH_`), composed into `settings.py`:

- `enabled` (bool, **toggleable** in dev/tests like `ratelimit`);
- `keycloak_base_url`, `corp_realm`, `manager_realm`, `api_audience`;
- service account: `admin_sa_client_id`, `admin_sa_client_secret` (`SecretStr`).

The **issuer / JWKS** URLs are **derived** from the realms (no hard-coded values).

### Token verification as a **port** (DIP)

```
features/identity/
  ports.py        # Protocol TokenVerifier.verify(token) -> Claims
                  # CurrentUser(sub, email, roles, realm, org_id)
                  # get_token_verifier() (stub raising RuntimeError)
  keycloak.py     # KeycloakTokenVerifier: multi-issuer, cached JWKS (httpx),
                  #   RS256, validates iss / aud / exp / signature
  dependencies.py # require_corp_user, require_manager(*roles)
  __init__.py
```

- Injected at the composition root (`main.py`), exactly like `GraphChatAgent`:
  `app.dependency_overrides[get_token_verifier] = KeycloakTokenVerifier`.
- Minimal deps: `pyjwt[crypto]` + `httpx` (already present).
- `AUTH_ENABLED=false` → dependencies return a dev `CurrentUser` → existing tests
  unchanged.

### Route protection + multi-tenant isolation

- **P2 (auth wall)**: `chat`, `knowledge`, `memory` move behind
  `Depends(require_corp_user)` at the router level. Every corp endpoint requires a
  login (`/health` stays open for probes).
- **Data isolation (folded into P3)**: `CurrentUser` carries an `org_id`. That
  `org_id` only has a source once **organizations** exist (the `management`
  feature), so data partitioning ships **with P3**, not P2. We will add `org_id`
  (and `owner_sub` where relevant) to data and **filter at the repository/adapter
  layer** via a **required scope** parameter (`RequireFacilityScope` pattern). No
  query will be able to omit the scope → no cross-organization leakage.

### `management` feature (isolated, `require_manager`)

```
features/management/
  router.py        # /management/users, /orgs, /grants, /audit
  ports.py         # UserDirectory: list / invite / enable / disable / set_roles
  keycloak_admin.py# Admin REST API adapter (corp realm, via service account)
  models.py        # Organization, AccessGrant, AuditEvent
  service.py       # orchestration + systematic audit write
  schemas.py
```

- **Users**: proxy the Keycloak Admin API (corp) → invite, enable/disable, assign
  `copilot-user`, attach to an organization.
- **Orgs / grants**: local tables (metadata, quotas, entitlements Keycloak does not
  carry).
- **Audit**: **append-only** table; every management action writes to it.

## Data model (new tables)

- `Organization`: `id`, `slug` (unique), `name`, timestamps.
- `AccessGrant`: `org_id`, `subject_sub` (Keycloak user), `role`/`entitlement`,
  optional quotas, timestamps.
- `AuditEvent` (append-only): `actor_sub`, `action`, `target`, `realm`, `ip`,
  `created_at`.
- `org_id` column added to isolated entities (`Project`, knowledge sources, threads)
  — migration + `scripts/init_db.py`.

## Frontend

### Electron (corp users)

- **PKCE** system-browser flow + loopback callback server (`openid-client`).
- **Tokens in the main process** (`safeStorage`), access token exposed to the renderer
  over IPC on demand, silent refresh.
- `api/client.ts`: wrapped `fetch` that injects `Authorization: Bearer …` and handles
  `401`. **Login gate** before the app shell.

### Manager console (separate React web app)

- New Vite target `manager/` (React / Vite / Tailwind / shadcn — reuses the `ui/`
  components), `keycloak-js` (PKCE) on the manager realm.
- Screens: users list + invite, enable/disable, roles, organizations, audit log.
  Consumes `/api/v1/management/*`.

## SDK

- `token=` (Bearer) parameter on the sync / async clients.
- `tests/test_openapi_conformance` covers the new models (existing guardrail).

## Security — key points

- Secrets (`admin_sa_client_secret`) as `SecretStr`, never logged, never returned to
  the client (cf. SEC-4).
- Refresh token **out of the renderer** (encrypted main process).
- Strict validation: RS256 signature, `iss`, `aud`, `exp`; cached JWKS with rotation
  (refetch on unknown `kid`).
- **Append-only** audit (never disable the log of your own actions).
- CORS stays the outermost middleware; auth applies **after** rate limiting.
- Least-privilege service account (only corp `realm-management`).

## Tests (without Keycloak)

- `KeycloakTokenVerifier`: JWKS served by `httpx.MockTransport`, valid and invalid
  iss/aud/exp cases, `kid` rotation.
- `require_corp_user` / `require_manager` dependencies: injected `StaticTokenVerifier`.
- `management`: mocked `UserDirectory` → test orchestration + audit write without
  calling Keycloak.
- Isolation: an org-A user cannot read org-B data.
- `openapi.json` freshness + SDK conformance.

## Implementation steps (small pushes, Gitflow)

| PR | Branch | Content | Depends on |
|----|--------|---------|------------|
| **P0** | `feature/auth-infra` | Keycloak service (compose) + 2 realm imports + `AuthSettings` | — |
| **P1** | `feature/auth-core` | `features/identity`: port + JWKS adapter + deps (**auth off** by default) | P0 |
| **P2** | `feature/auth-tenant-scope` | Auth wall: protect chat/knowledge/memory (login required) | P1 |
| **P3a** | `feature/management` | Orgs + grants + append-only audit + `require_manager` endpoints | P1 |
| **P3b** | `feature/management-users` | `UserDirectory` (Keycloak Admin API via SA) + user endpoints | P3a |
| **P3c** | `feature/auth-data-scope` | `org_id` isolation: **memory** feature (model + stores + tools + agent) | P3a |
| **P3c-2** | `feature/auth-data-scope-kb` | `org_id` isolation: **knowledge** feature (same patterns) | P3c |
| **P4** | `feature/electron-login` | PKCE login gate + Bearer on `client.ts` | P1 |
| **P5** | `feature/manager-console` | Manager web app (React) | P3 |
| **P6** | `feature/auth-docs-sdk` | SDK `token=` + fr/en docs + roadmap update | P2/P3 |

## Watch-outs

- New tables + `org_id` column → re-run `scripts/init_db.py` in dev.
- **Idempotent** realm import (import at Keycloak container startup).
- Audience mapper is required, otherwise `aud` is missing → 401.
- Provide a **dev mode** (`AUTH_ENABLED=false`) to avoid blocking the local workflow.

## Decisions settled (this document)

- **2 realms** Keycloak (corp + manager). ✅
- Manager console = **separate React web app**. ✅
- Corp identities **managed in Keycloak** for now (federation deferred). ✅
- Start: **ADR first** (this document), then P0. 🟦
