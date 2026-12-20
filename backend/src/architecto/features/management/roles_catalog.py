"""Catalogue des rôles & permissions, groupés par realm.

Source de vérité **documentaire** des rôles de la plateforme et de ce qu'ils
autorisent réellement dans Architecto (les permissions sont appliquées en code :
`require_manager(*MANAGE_ROLES)`, `AUDIT_ROLES`, `CORP_ACCESS_ROLE`).

Le realm **corp** est administrable par le service-account backend : ses rôles
peuvent être enrichis en live et gérés (création/suppression). Le realm
**manager** n'est pas administrable par ce compte : ses rôles sont fournis par le
catalogue et exposés en lecture seule.
"""

from __future__ import annotations

from dataclasses import dataclass, field

MANAGER_REALM = "architecto-manager"
CORP_REALM = "architecto-corp"

SOURCE_BUILTIN = "builtin"
SOURCE_KEYCLOAK = "keycloak"


@dataclass(frozen=True)
class Permission:
    key: str
    label: str


# Permissions appliquées dans le code (clés stables).
P_MANAGE_TEAMS = Permission("manage:teams", "Gérer les teams (créer, éditer, activer/supprimer)")
P_MANAGE_USERS = Permission("manage:users", "Gérer les utilisateurs (inviter, activer, rôles)")
P_MANAGE_KNOWLEDGE = Permission("manage:knowledge", "Gérer la base de connaissances (ingestion)")
P_MANAGE_ROLES = Permission("manage:roles", "Gérer les rôles du realm corp (créer/supprimer)")
P_READ_AUDIT = Permission("read:audit", "Consulter le journal d'audit")
P_USE_APP = Permission("use:app", "Utiliser l'application (chat, connaissances, mémoire)")


@dataclass
class RoleView:
    """Un rôle tel qu'exposé à la console (catalogue + éventuel live Keycloak)."""

    realm: str
    name: str
    description: str
    permissions: list[Permission]
    source: str = SOURCE_BUILTIN
    editable: bool = False  # supprimable via l'API (rôles corp personnalisés)


@dataclass
class RealmRolesView:
    """Groupe de rôles d'un realm."""

    realm: str
    label: str
    managed: bool  # création/suppression de rôles possibles via l'API ?
    roles: list[RoleView] = field(default_factory=list)


# --- Catalogue par défaut (rôles définis à l'import des realms) ----------------

_MANAGER_ROLES: list[RoleView] = [
    RoleView(
        realm=MANAGER_REALM,
        name="platform-admin",
        description="Administrateur plateforme — accès total à la console.",
        permissions=[
            P_MANAGE_TEAMS,
            P_MANAGE_USERS,
            P_MANAGE_KNOWLEDGE,
            P_MANAGE_ROLES,
            P_READ_AUDIT,
        ],
    ),
    RoleView(
        realm=MANAGER_REALM,
        name="user-manager",
        description="Gestion des teams, utilisateurs, connaissances et rôles (sans l'audit).",
        permissions=[P_MANAGE_TEAMS, P_MANAGE_USERS, P_MANAGE_KNOWLEDGE, P_MANAGE_ROLES],
    ),
    RoleView(
        realm=MANAGER_REALM,
        name="auditor",
        description="Lecture seule du journal d'audit.",
        permissions=[P_READ_AUDIT],
    ),
]

_CORP_ROLES: list[RoleView] = [
    RoleView(
        realm=CORP_REALM,
        name="copilot-user",
        description="Accès à l'application Architecto (chat, connaissances, mémoire).",
        permissions=[P_USE_APP],
    ),
    RoleView(
        realm=CORP_REALM,
        name="project-owner",
        description="Rôle projet élevé (optionnel).",
        permissions=[P_USE_APP],
    ),
]

# Catalogue des permissions attribuables (clés stables). Les rôles corp
# personnalisés portent leurs permissions dans l'attribut Keycloak `permissions`
# (descriptif : l'application n'applique que les rôles builtin en code).
ALL_PERMISSIONS: list[Permission] = [
    P_USE_APP,
    P_MANAGE_TEAMS,
    P_MANAGE_USERS,
    P_MANAGE_KNOWLEDGE,
    P_MANAGE_ROLES,
    P_READ_AUDIT,
]
_PERMISSION_BY_KEY: dict[str, Permission] = {p.key: p for p in ALL_PERMISSIONS}


def valid_permission_keys() -> frozenset[str]:
    return frozenset(_PERMISSION_BY_KEY)


def permissions_from_keys(keys: list[str]) -> list[Permission]:
    """Mappe des clés de permission vers le catalogue (clé inconnue → libellé = clé)."""
    seen: set[str] = set()
    out: list[Permission] = []
    for key in keys:
        if key in seen:
            continue
        seen.add(key)
        out.append(_PERMISSION_BY_KEY.get(key, Permission(key, key)))
    return out


REALM_LABELS = {
    MANAGER_REALM: "Administration (realm manager)",
    CORP_REALM: "Application (realm corp)",
}

# Rôles techniques Keycloak à ne jamais exposer/gérer.
_KEYCLOAK_RESERVED = frozenset({"offline_access", "uma_authorization"})


def _is_reserved(name: str) -> bool:
    return name in _KEYCLOAK_RESERVED or name.startswith("default-roles-")


def builtin_manager_roles() -> list[RoleView]:
    """Copie des rôles builtin du realm manager (lecture seule)."""
    return [
        RoleView(r.realm, r.name, r.description, list(r.permissions), r.source, r.editable)
        for r in _MANAGER_ROLES
    ]


def builtin_corp_roles() -> list[RoleView]:
    """Copie des rôles builtin du realm corp."""
    return [
        RoleView(r.realm, r.name, r.description, list(r.permissions), r.source, r.editable)
        for r in _CORP_ROLES
    ]


def builtin_corp_role_names() -> frozenset[str]:
    return frozenset(r.name for r in _CORP_ROLES)


def merge_corp_live_roles(live: list[tuple[str, str | None, list[str]]]) -> list[RoleView]:
    """Fusionne les rôles builtin corp avec les rôles live de Keycloak.

    - un rôle builtin présent en live garde sa description/permissions riches ;
    - un rôle live inconnu du catalogue est ajouté (source Keycloak, éditable),
      ses permissions proviennent de l'attribut `permissions` du rôle ;
    - les rôles techniques Keycloak sont ignorés.
    """
    builtin = builtin_corp_roles()
    known = {r.name for r in builtin}
    extra: list[RoleView] = []
    for name, description, perm_keys in live:
        if name in known or _is_reserved(name):
            continue
        extra.append(
            RoleView(
                realm=CORP_REALM,
                name=name,
                description=description or "Rôle personnalisé (Keycloak).",
                permissions=permissions_from_keys(perm_keys),
                source=SOURCE_KEYCLOAK,
                editable=True,
            )
        )
    extra.sort(key=lambda r: r.name)
    return builtin + extra
