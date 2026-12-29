from pydantic import BaseModel, Field

# Couleur d'identité d'une team : hex `#RRGGBB` (court `#RGB` refusé, pour cohérence).
HEX_COLOR = r"^#[0-9a-fA-F]{6}$"


class OrgIn(BaseModel):
    slug: str = Field(min_length=1, max_length=255)
    name: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    # Facultatif : si absent, le serveur choisit une couleur aléatoire.
    color: str | None = Field(default=None, pattern=HEX_COLOR)


class OrgOut(BaseModel):
    id: str
    slug: str
    name: str
    description: str | None = None
    enabled: bool = True
    color: str | None = None


class OrgsList(BaseModel):
    organizations: list[OrgOut]


class OrgEditIn(BaseModel):
    """Édition d'une team : nom, description, état actif et/ou couleur (partiel)."""

    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    enabled: bool | None = None
    color: str | None = Field(default=None, pattern=HEX_COLOR)


class GrantIn(BaseModel):
    org_slug: str = Field(min_length=1)
    subject_sub: str = Field(min_length=1)
    role: str = Field(default="member", max_length=64)


class GrantOut(BaseModel):
    id: str
    org_slug: str
    subject_sub: str
    role: str


class GrantsList(BaseModel):
    grants: list[GrantOut]


class UserOut(BaseModel):
    id: str
    username: str
    email: str | None
    enabled: bool
    # Rôles realm attribués (hors rôles techniques) ; vide si non résolus.
    roles: list[str] = []
    # Date de création (ISO 8601 UTC) ou null si inconnue.
    created_at: str | None = None


class UsersList(BaseModel):
    users: list[UserOut]


class UserInviteIn(BaseModel):
    username: str = Field(min_length=1, max_length=255)
    email: str = Field(min_length=3, max_length=255)


class UserEnabledIn(BaseModel):
    enabled: bool


class UserRoleIn(BaseModel):
    role: str = Field(min_length=1, max_length=64)


class PermissionOut(BaseModel):
    key: str
    label: str


class RoleOut(BaseModel):
    realm: str
    name: str
    description: str
    permissions: list[PermissionOut]
    source: str  # "builtin" | "keycloak"
    editable: bool  # renommer/éditer (nom+description) + supprimer (rôles personnalisés)
    permissions_editable: bool = False  # éditer les permissions (perso. + builtin)


class RealmRolesOut(BaseModel):
    realm: str
    label: str
    managed: bool  # création/suppression de rôles possibles via l'API ?
    roles: list[RoleOut]


class ResourceOut(BaseModel):
    """Une ressource et ses actions (permissions) attribuables, pour l'UI."""

    key: str
    label: str
    realm: str
    actions: list[PermissionOut]


class RolesByRealm(BaseModel):
    realms: list[RealmRolesOut]
    # Permissions attribuables, à plat (compat) et groupées par ressource/realm.
    catalog: list[PermissionOut] = []
    resources: list[ResourceOut] = []


class MeOut(BaseModel):
    """Identité courante résolue : rôles + permissions effectives."""

    sub: str
    realm: str
    roles: list[str]
    permissions: list[str]


class RoleCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$")
    description: str | None = Field(default=None, max_length=255)
    # Realm cible : "corp" ou "manager" (défaut corp pour compat).
    realm: str = Field(default="architecto-corp")
    # Permissions attribuées dès la création (optionnel, validées contre le catalogue).
    permissions: list[str] | None = Field(default=None)


class RoleMembersOut(BaseModel):
    """Utilisateurs portant un rôle (compteur + garde-fou de suppression)."""

    realm: str
    name: str
    available: bool  # l'annuaire du realm est-il administrable (sinon count indicatif = 0) ?
    count: int
    users: list[UserOut]


class RoleUpdateIn(BaseModel):
    """Édition d'un rôle personnalisé : nom, description et/ou permissions (partiel)."""

    # Nouveau nom (renommage). `None` = inchangé.
    new_name: str | None = Field(
        default=None, min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$"
    )
    description: str | None = Field(default=None, max_length=255)
    permissions: list[str] | None = Field(default=None)
    realm: str = Field(default="architecto-corp")


class AuditOut(BaseModel):
    id: str
    actor_sub: str
    action: str
    target: str
    realm: str
    detail: str
    created_at: str


class AuditList(BaseModel):
    events: list[AuditOut]


# --- base de connaissances (vue admin enrichie) -----------------------------


class ManagedSourceOut(BaseModel):
    """Une source ingérée, vue admin : porte sa portée, son auteur et sa date."""

    source: str
    title: str
    chunk_count: int
    scope: str  # org_id effectif ("__all__" = entreprise, sinon slug de team)
    ingested_by: str | None = None
    updated_at: str | None = None


class ManagedSourcesList(BaseModel):
    sources: list[ManagedSourceOut]


class ChunkOut(BaseModel):
    index: int
    text: str


class SourceDetail(BaseModel):
    """Métadonnées complètes d'une source + le texte de ses chunks."""

    source: str
    title: str
    scope: str
    chunk_count: int
    content_hash: str
    ingested_by: str | None = None
    created_at: str | None = None
    updated_at: str | None = None
    chunks: list[ChunkOut]


class SourceEditIn(BaseModel):
    """Édition d'une source : nouveau titre et/ou nouvelle portée (déplacement)."""

    title: str | None = Field(default=None, min_length=1, max_length=255)
    scope: str | None = Field(default=None, min_length=1)


class IngestionJobOut(BaseModel):
    """État d'une tâche d'ingestion asynchrone."""

    id: int
    scope: str  # org_id effectif
    status: str  # pending | running | succeeded | failed
    created_by: str | None = None
    files: int
    processed: int
    skipped_unchanged: int
    skipped_empty: int
    chunks: int
    rejected: list[str] = []
    error: str | None = None
    created_at: str | None = None
    started_at: str | None = None
    finished_at: str | None = None


class IngestionJobsList(BaseModel):
    jobs: list[IngestionJobOut]


class IngestionAccepted(BaseModel):
    """Réponse `202` : l'ingestion a été enfilée."""

    job_id: int
    status: str
