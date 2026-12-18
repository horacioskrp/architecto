# Infra — Keycloak (auth entreprise)

Fournisseur d'identité OIDC d'Architecto. Voir la conception :
[`docs/fr/design/enterprise-auth.md`](../../docs/fr/design/enterprise-auth.md).

## Deux realms

| Realm | Population | Clients |
|---|---|---|
| `architecto-corp` | utilisateurs de l'entreprise | `architecto-desktop` (PKCE), `architecto-api` (audience), `architecto-admin-sa` (service-account backend) |
| `architecto-manager` | administrateurs plateforme | `manager-web` (PKCE) |

Les fichiers `realms/*.json` sont **importés au démarrage** du conteneur
(`start-dev --import-realm`), de façon idempotente.

## Démarrage (dev)

```bash
docker compose up -d keycloak-db keycloak
```

- Console admin : <http://localhost:8080> — identifiants bootstrap `admin` / `admin`.
- Issuer corp : `http://localhost:8080/realms/architecto-corp`
- Issuer manager : `http://localhost:8080/realms/architecto-manager`
- JWKS : `<issuer>/protocol/openid-connect/certs`

Vérifier qu'un realm répond :

```bash
curl -s http://localhost:8080/realms/architecto-corp/.well-known/openid-configuration | jq .issuer
```

## Secrets

Le secret du client `architecto-admin-sa` est `change-me-dev-secret` **en dev
uniquement** (défini dans le realm importé et dans `docker-compose.yml`). En
staging/prod : régénérer le secret côté Keycloak et l'injecter via
`AUTH_ADMIN_SA_CLIENT_SECRET` (jamais commité).

## Production (notes)

- `start` (pas `start-dev`) derrière TLS, `KC_HOSTNAME` défini, `sslRequired`
  des realms à `all`/`external`.
- Identifiants bootstrap et secrets injectés par l'orchestrateur, pas de valeurs
  par défaut.
- Base `keycloak-db` sauvegardée comme toute base de prod.
