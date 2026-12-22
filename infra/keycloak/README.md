# Infra — Keycloak (auth entreprise)

Fournisseur d'identité OIDC d'Architecto. Voir la conception :
[`docs/fr/design/enterprise-auth.md`](../../docs/fr/design/enterprise-auth.md).

## Deux realms

| Realm | Population | Clients |
|---|---|---|
| `architecto-corp` | utilisateurs de l'entreprise | `architecto-desktop` (PKCE), `architecto-api` (audience), `architecto-admin-sa` (service-account backend) |
| `architecto-manager` | administrateurs plateforme | `manager-web` (PKCE), `architecto-manager-admin-sa` (service-account backend, **optionnel**) |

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

## Gestion des rôles (service-account)

La console (page **Rôles & permissions**) peut **créer/supprimer** des rôles du
realm **corp** et les **assigner**. Le service-account `architecto-admin-sa`
porte pour cela, en plus de `manage-users`/`view-users`/`query-users`/`query-groups`,
les rôles `realm-management` **`view-realm`** (lister les rôles) et
**`manage-realm`** (créer/supprimer des rôles).

> ⚠️ **Sécurité** : `manage-realm` est un droit **large** (il permet aussi de
> modifier la configuration du realm corp, pas seulement les rôles). Il est
> accordé ici pour la gestion active des rôles depuis la console. En
> durcissement, restreindre ce compte ou dédier un service-account distinct à la
> gestion des rôles.

### Realm manager administrable (optionnel)

La page **Rôles & permissions** peut aussi gérer les rôles du realm **manager**
(créer/éditer/supprimer + éditer les permissions fines par ressource) **dès
qu'un service-account manager est configuré**. Sans lui, le realm manager reste
en lecture seule (repli sur le catalogue builtin), sans erreur.

Prérequis côté Keycloak (réalisé par l'exploitant) :

1. Dans le realm `architecto-manager`, créer un client confidentiel
   `architecto-manager-admin-sa` avec *Service accounts enabled*.
2. Lui attribuer, sur le client `realm-management` de **ce** realm, les rôles
   `view-realm` et `manage-realm` (créer/lister/éditer/supprimer des rôles).
3. Renseigner côté backend :
   - `AUTH_MANAGER_ADMIN_SA_CLIENT_ID` (défaut `architecto-manager-admin-sa`)
   - `AUTH_MANAGER_ADMIN_SA_CLIENT_SECRET` (le secret du client ; **jamais
     commité**).

En **dev (`AUTH_ENABLED=false`)** rien de tout cela n'est requis : le repli
dev-admin donne déjà accès à tout, et l'édition manager est testable via l'UI.
Les permissions des rôles personnalisés sont portées par l'attribut `permissions`
du rôle Keycloak ; un mapper de protocole peut les injecter dans le token
(claim `permissions`) pour l'enforcement des rôles non-builtin.

## Secrets

Le secret du client `architecto-admin-sa` est `change-me-dev-secret` **en dev
uniquement** (défini dans le realm importé et dans `docker-compose.yml`). En
staging/prod : régénérer le secret côté Keycloak et l'injecter via
`AUTH_ADMIN_SA_CLIENT_SECRET` (jamais commité).

Le client manager `architecto-manager-admin-sa` (optionnel) suit la même règle :
son secret est injecté via `AUTH_MANAGER_ADMIN_SA_CLIENT_SECRET`, jamais commité.
Tant qu'il est vide, le realm manager reste en lecture seule.

## Thème de connexion `architecto`

Thème de login maison (split-screen, palette noir, logo Architecto), appliqué aux
pages de connexion **et associées** (mot de passe oublié, mise à jour, OTP…).

- Source : [`themes/architecto/login/`](themes/architecto/login/) — `template.ftl`
  (gabarit split-screen), `resources/css/architecto.css`, `resources/img/`.
- Monté dans le conteneur : `./infra/keycloak/themes:/opt/keycloak/themes:ro`
  (cf. `docker-compose.yml`).
- Activé par realm via `"loginTheme": "architecto"` dans `realms/*.json`
  (appliqué **à l'import** d'un realm neuf).

> L'import de realm est idempotent **à la création** : si le realm existe déjà,
> modifier le JSON ne suffit pas. Appliquer le thème à chaud :
>
> ```bash
> docker exec architecto-keycloak /opt/keycloak/bin/kcadm.sh config credentials \
>   --server http://localhost:8080 --realm master --user admin --password admin
> docker exec architecto-keycloak /opt/keycloak/bin/kcadm.sh \
>   update realms/architecto-manager -s loginTheme=architecto
> ```
>
> En `start-dev`, le cache de thèmes est désactivé : un rechargement suffit pour
> voir les modifications du template/CSS.

## Production (notes)

- `start` (pas `start-dev`) derrière TLS, `KC_HOSTNAME` défini, `sslRequired`
  des realms à `all`/`external`.
- Identifiants bootstrap et secrets injectés par l'orchestrateur, pas de valeurs
  par défaut.
- Base `keycloak-db` sauvegardée comme toute base de prod.
