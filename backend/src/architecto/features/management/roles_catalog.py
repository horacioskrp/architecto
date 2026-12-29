"""Catalogue des rôles & permissions, organisé **par ressource × action**.

Source de vérité des rôles de la plateforme et de ce qu'ils autorisent. Les
permissions sont des clés stables `ressource:action` (ex. `teams:create`) et
sont **réellement appliquées** par l'enforcement (`require_permission(...)`), la
résolution `rôles → permissions` passant par `permissions_for_roles`.

Deux realms, deux périmètres :
- **manager** (`architecto-manager`) : accès à la console d'administration ;
- **corp** (`architecto-corp`) : accès à l'app Electron (`frontend/`).

Les deux realms sont administrables (création/édition/suppression de rôles,
édition des permissions fines). Les rôles personnalisés portent leurs clés de
permission dans l'attribut Keycloak `permissions` du rôle.
"""

from __future__ import annotations

from dataclasses import dataclass, field

MANAGER_REALM = "architecto-manager"
CORP_REALM = "architecto-corp"

SOURCE_BUILTIN = "builtin"
SOURCE_KEYCLOAK = "keycloak"


@dataclass(frozen=True)
class Permission:
    """Une permission atomique `ressource:action`."""

    key: str
    label: str


@dataclass(frozen=True)
class Resource:
    """Une ressource de l'app et les actions (permissions) qui s'y rattachent."""

    key: str
    label: str
    realm: str
    actions: tuple[Permission, ...]


def _p(resource: str, action: str, label: str) -> Permission:
    return Permission(f"{resource}:{action}", label)


# --- Ressources par realm -----------------------------------------------------

MANAGER_RESOURCES: tuple[Resource, ...] = (
    Resource(
        "dashboard",
        "Tableau de bord",
        MANAGER_REALM,
        (_p("dashboard", "view", "Consulter le tableau de bord"),),
    ),
    Resource(
        "teams",
        "Teams",
        MANAGER_REALM,
        (
            _p("teams", "view", "Consulter les teams"),
            _p("teams", "create", "Créer une team"),
            _p("teams", "update", "Modifier une team"),
            _p("teams", "delete", "Supprimer / désactiver une team"),
        ),
    ),
    Resource(
        "users",
        "Utilisateurs",
        MANAGER_REALM,
        (
            _p("users", "view", "Consulter les utilisateurs"),
            _p("users", "invite", "Inviter un utilisateur"),
            _p("users", "update", "Modifier un utilisateur (activer/désactiver)"),
            _p("users", "assign_role", "Attribuer un rôle à un utilisateur"),
        ),
    ),
    Resource(
        "roles",
        "Rôles & permissions",
        MANAGER_REALM,
        (
            _p("roles", "view", "Consulter les rôles"),
            _p("roles", "create", "Créer un rôle"),
            _p("roles", "update", "Modifier un rôle (permissions)"),
            _p("roles", "delete", "Supprimer un rôle"),
        ),
    ),
    Resource(
        "knowledge",
        "Connaissances",
        MANAGER_REALM,
        (
            _p("knowledge", "view", "Consulter les sources de connaissances"),
            _p("knowledge", "ingest", "Ingérer des documents"),
            _p("knowledge", "update", "Modifier une source (titre, portée)"),
            _p("knowledge", "delete", "Supprimer une source"),
        ),
    ),
    Resource(
        "memory",
        "Mémoire",
        MANAGER_REALM,
        (_p("memory", "view", "Consulter les projets et décisions mémorisés"),),
    ),
    Resource(
        "audit",
        "Audit",
        MANAGER_REALM,
        (_p("audit", "view", "Consulter le journal d'audit"),),
    ),
    Resource(
        "usage",
        "Usage & quotas",
        MANAGER_REALM,
        (
            _p("usage", "view", "Consulter la consommation et les quotas"),
            _p("usage", "manage", "Définir / retirer les quotas (membre, team)"),
        ),
    ),
    Resource(
        "models",
        "Modèles & configuration",
        MANAGER_REALM,
        (
            _p("models", "view", "Consulter le catalogue de modèles LLM"),
            _p("models", "manage", "Activer / désactiver les modèles et le défaut"),
        ),
    ),
)

CORP_RESOURCES: tuple[Resource, ...] = (
    Resource(
        "app",
        "Application",
        CORP_REALM,
        (_p("app", "use", "Accéder à l'application Architecto (Electron)"),),
    ),
    Resource(
        "chat",
        "Copilote",
        CORP_REALM,
        (_p("chat", "use", "Dialoguer avec le copilote"),),
    ),
    Resource(
        "knowledge",
        "Connaissances",
        CORP_REALM,
        (_p("knowledge", "read", "Consulter la base de connaissances"),),
    ),
    Resource(
        "memory",
        "Mémoire",
        CORP_REALM,
        (_p("memory", "read", "Consulter la mémoire projet"),),
    ),
)

RESOURCES_BY_REALM: dict[str, tuple[Resource, ...]] = {
    MANAGER_REALM: MANAGER_RESOURCES,
    CORP_REALM: CORP_RESOURCES,
}


def catalog_for_realm(realm: str) -> list[Resource]:
    """Ressources (et leurs actions) attribuables dans un realm."""
    return list(RESOURCES_BY_REALM.get(realm, ()))


def _perms_of_realm(realm: str) -> list[Permission]:
    return [a for r in RESOURCES_BY_REALM.get(realm, ()) for a in r.actions]


# Index global clé -> Permission (pas de collision de clés entre realms :
# knowledge:view/read, memory:view/read sont distincts).
_PERMISSION_BY_KEY: dict[str, Permission] = {
    p.key: p for realm in RESOURCES_BY_REALM for p in _perms_of_realm(realm)
}

# Liste plate (compat : catalogue « tout realm confondu »).
ALL_PERMISSIONS: list[Permission] = list(_PERMISSION_BY_KEY.values())


def _k(key: str) -> Permission:
    return _PERMISSION_BY_KEY[key]


def valid_permission_keys(realm: str | None = None) -> frozenset[str]:
    """Clés de permission valides (globalement, ou restreintes à un realm)."""
    if realm is None:
        return frozenset(_PERMISSION_BY_KEY)
    return frozenset(p.key for p in _perms_of_realm(realm))


def permissions_from_keys(keys: list[str]) -> list[Permission]:
    """Mappe des clés vers le catalogue (clé inconnue → libellé = clé)."""
    seen: set[str] = set()
    out: list[Permission] = []
    for key in keys:
        if key in seen:
            continue
        seen.add(key)
        out.append(_PERMISSION_BY_KEY.get(key, Permission(key, key)))
    return out


# --- Compatibilité : anciennes clés plates -> nouvelles clés fines ------------

_ALIASES: dict[str, tuple[str, ...]] = {
    "use:app": ("app:use", "chat:use", "knowledge:read", "memory:read"),
    "read:audit": ("audit:view",),
    "manage:teams": ("teams:view", "teams:create", "teams:update", "teams:delete"),
    "manage:users": ("users:view", "users:invite", "users:update", "users:assign_role"),
    "manage:knowledge": (
        "knowledge:view",
        "knowledge:ingest",
        "knowledge:update",
        "knowledge:delete",
    ),
    "manage:roles": ("roles:view", "roles:create", "roles:update", "roles:delete"),
}


def expand_aliases(keys: list[str]) -> frozenset[str]:
    """Normalise une liste de clés (anciennes incluses) vers les clés fines actuelles."""
    out: set[str] = set()
    for key in keys:
        if key in _ALIASES:
            out.update(_ALIASES[key])
        else:
            out.add(key)
    return frozenset(out)


@dataclass
class RoleView:
    """Un rôle tel qu'exposé à la console (catalogue + éventuel live Keycloak)."""

    realm: str
    name: str
    description: str
    permissions: list[Permission]
    source: str = SOURCE_BUILTIN
    editable: bool = False  # renommer/éditer (nom+description) + supprimer (rôles personnalisés)
    # Éditer les permissions (ajout/retrait) : vrai pour les rôles personnalisés
    # **et** les rôles builtin (le nom/la description restent du catalogue).
    permissions_editable: bool = False


@dataclass
class RealmRolesView:
    """Groupe de rôles d'un realm."""

    realm: str
    label: str
    managed: bool  # création/suppression de rôles possibles via l'API ?
    roles: list[RoleView] = field(default_factory=list)


# --- Catalogue par défaut (rôles builtin) -------------------------------------

_MANAGER_ALL = [p.key for p in _perms_of_realm(MANAGER_REALM)]

_MANAGER_ROLES: list[RoleView] = [
    RoleView(
        realm=MANAGER_REALM,
        name="platform-admin",
        description="Administrateur plateforme — accès total à la console.",
        permissions=[_k(k) for k in _MANAGER_ALL],
    ),
    RoleView(
        realm=MANAGER_REALM,
        name="user-manager",
        description="Gestion des teams, utilisateurs, connaissances, rôles, quotas et modèles (sans l'audit).",
        permissions=[
            _k(k)
            for k in _MANAGER_ALL
            if k.split(":", 1)[0]
            in {"dashboard", "teams", "users", "roles", "knowledge", "usage", "models"}
        ],
    ),
    RoleView(
        realm=MANAGER_REALM,
        name="auditor",
        description="Lecture seule du tableau de bord et du journal d'audit.",
        permissions=[_k("dashboard:view"), _k("audit:view")],
    ),
]

_CORP_ALL = [p.key for p in _perms_of_realm(CORP_REALM)]

_CORP_ROLES: list[RoleView] = [
    RoleView(
        realm=CORP_REALM,
        name="copilot-user",
        description="Accès à l'application Architecto (chat, connaissances, mémoire).",
        permissions=[_k(k) for k in _CORP_ALL],
    ),
    RoleView(
        realm=CORP_REALM,
        name="project-owner",
        description="Rôle projet élevé (optionnel).",
        permissions=[_k(k) for k in _CORP_ALL],
    ),
]

# Les rôles builtin sont éditables côté **permissions** (ajout/retrait) depuis la
# console ; leur nom et leur description restent la source de vérité du catalogue
# (donc ni renommage ni suppression). Les permissions éditées sont persistées
# dans l'attribut Keycloak `permissions` du rôle et relues par `merge_live_roles`.
for _builtin in (*_MANAGER_ROLES, *_CORP_ROLES):
    _builtin.permissions_editable = True

_BUILTIN_ROLES: dict[str, list[RoleView]] = {
    MANAGER_REALM: _MANAGER_ROLES,
    CORP_REALM: _CORP_ROLES,
}


REALM_LABELS = {
    MANAGER_REALM: "Administration (realm manager)",
    CORP_REALM: "Application (realm corp)",
}

# Rôles techniques Keycloak à ne jamais exposer/gérer.
_KEYCLOAK_RESERVED = frozenset({"offline_access", "uma_authorization"})


def _is_reserved(name: str) -> bool:
    return name in _KEYCLOAK_RESERVED or name.startswith("default-roles-")


def _copy(roles: list[RoleView]) -> list[RoleView]:
    return [
        RoleView(
            r.realm,
            r.name,
            r.description,
            list(r.permissions),
            r.source,
            r.editable,
            r.permissions_editable,
        )
        for r in roles
    ]


def builtin_manager_roles() -> list[RoleView]:
    """Copie des rôles builtin du realm manager."""
    return _copy(_MANAGER_ROLES)


def builtin_corp_roles() -> list[RoleView]:
    """Copie des rôles builtin du realm corp."""
    return _copy(_CORP_ROLES)


def builtin_role_names(realm: str) -> frozenset[str]:
    return frozenset(r.name for r in _BUILTIN_ROLES.get(realm, []))


def builtin_corp_role_names() -> frozenset[str]:
    return builtin_role_names(CORP_REALM)


def permissions_for_roles(realm: str, role_names: frozenset[str] | set[str]) -> frozenset[str]:
    """Résout un ensemble de noms de rôles builtin vers leurs clés de permission.

    Les rôles personnalisés (hors builtin) ne sont pas connus ici : leurs
    permissions proviennent de l'attribut Keycloak du rôle (ou d'un claim de
    token côté enforcement). Cette fonction couvre les rôles builtin.
    """
    out: set[str] = set()
    for r in _BUILTIN_ROLES.get(realm, []):
        if r.name in role_names:
            out.update(p.key for p in r.permissions)
    return frozenset(out)


def merge_live_roles(
    realm: str, live: list[tuple[str, str | None, list[str]]]
) -> list[RoleView]:
    """Fusionne les rôles builtin d'un realm avec les rôles live de Keycloak.

    - un rôle builtin garde son nom/sa description du catalogue, mais ses
      **permissions** sont surchargées par l'attribut live `permissions` du rôle
      quand il est présent (édition depuis la console) ; sinon le défaut catalogue ;
    - un rôle live inconnu du catalogue est ajouté (source Keycloak, éditable),
      ses permissions proviennent de l'attribut `permissions` du rôle (alias
      anciens normalisés) ;
    - les rôles techniques Keycloak sont ignorés.
    """
    live_perms_by_name: dict[str, list[str]] = {name: perm_keys for name, _, perm_keys in live}
    builtin = _copy(_BUILTIN_ROLES.get(realm, []))
    for role in builtin:
        override = live_perms_by_name.get(role.name)
        if override:  # attribut présent et non vide → l'édition console prime
            role.permissions = permissions_from_keys(sorted(expand_aliases(override)))
    known = {r.name for r in builtin}
    extra: list[RoleView] = []
    for name, description, perm_keys in live:
        if name in known or _is_reserved(name):
            continue
        extra.append(
            RoleView(
                realm=realm,
                name=name,
                description=description or "Rôle personnalisé (Keycloak).",
                permissions=permissions_from_keys(sorted(expand_aliases(perm_keys))),
                source=SOURCE_KEYCLOAK,
                editable=True,
                permissions_editable=True,
            )
        )
    extra.sort(key=lambda r: r.name)
    return builtin + extra


def merge_corp_live_roles(live: list[tuple[str, str | None, list[str]]]) -> list[RoleView]:
    """Compat : fusion des rôles corp (délègue à `merge_live_roles`)."""
    return merge_live_roles(CORP_REALM, live)
