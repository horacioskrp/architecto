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

### Administrator (Manager console)

1. React SPA + `keycloak-js` (PKCE) on the **manager** realm.
2. Calls go to `/api/v1/management/*` as `Bearer`.
3. The backend verifies `iss = manager` + required role, then acts on the corp realm
   **via the service account** and **writes an audit** record.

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
