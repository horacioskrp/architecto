# Console Manager — Architecto

Application web (React + Vite) de gestion de la plateforme : teams (tenants),
accès, utilisateurs et journal d'audit. Consomme l'API `/api/v1/management` du
backend, réservée aux administrateurs plateforme (realm `architecto-manager`).

> Note : « team » est le libellé d'interface du tenant ; l'API backend conserve
> le vocabulaire `org` (`/management/orgs`, `org_id`).

## Développement

```bash
npm install
npm run dev        # http://localhost:5174
```

Par défaut l'auth est **désactivée** (`VITE_AUTH_ENABLED=false`) : la console
fonctionne contre un backend en `AUTH_ENABLED=false` (repli « dev-admin »), sans
Keycloak. Voir [`.env.example`](.env.example).

## Authentification (OIDC / PKCE)

Avec `VITE_AUTH_ENABLED=true`, la console redirige vers Keycloak
(Authorization Code + PKCE, client public `manager-web`). Le jeton d'accès est
gardé **en mémoire** (un rechargement complet renvoie vers Keycloak, rapide grâce
au cookie SSO). Le Bearer est attaché aux appels API.

Le client `manager-web` du realm autorise déjà `http://localhost:5174/*`
(redirect) et porte l'audience `architecto-api` attendue par le backend.

## Interface

UI bâtie sur **Radix UI** (primitives accessibles : `Select`, `Switch`,
`DropdownMenu`, `AlertDialog`, `Toast`, `Label`, `Avatar`, `Separator`) +
**Tailwind**. Le système de couleurs reprend la console admin **Keycloak**
(PatternFly) : topbar quasi noire, barre latérale ardoise à sections, contenu
clair, primaire bleu `#0066cc`, toggles teal `#009596`.

## Scripts

| Commande | Rôle |
|----------|------|
| `npm run dev` | Serveur de dev (port 5174) |
| `npm run typecheck` | `tsc` (app + config) |
| `npm test` | Tests unitaires (Vitest) |
| `npm run build` | Typecheck + build de production |
