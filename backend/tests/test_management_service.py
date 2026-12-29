"""Tests du ManagementService avec des stores en mémoire (sans base)."""

from __future__ import annotations

import pytest

from architecto.features.management.ports import (
    AuditRecord,
    GrantRecord,
    OrgRecord,
    UserRecord,
)
from architecto.features.management.service import (
    DirectoryUnavailableError,
    GrantNotFoundError,
    ManagementService,
    OrganizationActiveError,
    OrganizationExistsError,
    OrganizationNotFoundError,
    RoleExistsError,
    RoleInvalidPermissionError,
    RoleLockoutError,
    RoleNotFoundError,
    RoleProtectedError,
)


class FakeOrgStore:
    def __init__(self) -> None:
        self.items: list[OrgRecord] = []
        self._id = 0

    def create(
        self, slug: str, name: str, description: str | None = None, color: str | None = None
    ) -> OrgRecord:
        self._id += 1
        rec = OrgRecord(id=str(self._id), slug=slug, name=name, description=description, color=color)
        self.items.append(rec)
        return rec

    def get_by_slug(self, slug: str) -> OrgRecord | None:
        return next((o for o in self.items if o.slug == slug), None)

    def list_all(self) -> list[OrgRecord]:
        return list(reversed(self.items))

    def update(
        self,
        slug: str,
        *,
        name: str | None = None,
        description: str | None = None,
        enabled: bool | None = None,
        color: str | None = None,
    ) -> OrgRecord | None:
        org = self.get_by_slug(slug)
        if org is None:
            return None
        if name is not None:
            org.name = name
        if description is not None:
            org.description = description or None
        if enabled is not None:
            org.enabled = enabled
        if color is not None:
            org.color = color
        return org

    def delete(self, slug: str) -> bool:
        org = self.get_by_slug(slug)
        if org is None:
            return False
        self.items.remove(org)
        return True

    def clear(self) -> None:
        self.items.clear()


class FakeGrantStore:
    def __init__(self, orgs: FakeOrgStore) -> None:
        self._orgs = orgs
        self.items: list[dict] = []
        self._id = 0

    def grant(self, org_id: str, subject_sub: str, role: str) -> GrantRecord:
        existing = next(
            (g for g in self.items if g["org_id"] == org_id and g["sub"] == subject_sub), None
        )
        if existing is None:
            self._id += 1
            existing = {"id": self._id, "org_id": org_id, "sub": subject_sub, "role": role}
            self.items.append(existing)
        else:
            existing["role"] = role
        slug = next(o.slug for o in self._orgs.items if o.id == org_id)
        return GrantRecord(str(existing["id"]), slug, subject_sub, role)

    def list_by_org(self, org_slug: str) -> list[GrantRecord]:
        org = self._orgs.get_by_slug(org_slug)
        if org is None:
            return []
        return [
            GrantRecord(str(g["id"]), org_slug, g["sub"], g["role"])
            for g in self.items
            if g["org_id"] == org.id
        ]

    def revoke(self, grant_id: str) -> GrantRecord | None:
        entry = next((g for g in self.items if str(g["id"]) == str(grant_id)), None)
        if entry is None:
            return None
        self.items.remove(entry)
        slug = next((o.slug for o in self._orgs.items if o.id == entry["org_id"]), entry["org_id"])
        return GrantRecord(str(entry["id"]), slug, entry["sub"], entry["role"])

    def clear(self) -> None:
        self.items.clear()


class FakeAuditStore:
    def __init__(self) -> None:
        self.events: list[AuditRecord] = []

    def record(self, *, actor_sub: str, action: str, target: str, realm: str, detail: str) -> None:
        self.events.append(
            AuditRecord(
                id=str(len(self.events) + 1),
                actor_sub=actor_sub,
                action=action,
                target=target,
                realm=realm,
                detail=detail,
                created_at="2026-01-01T00:00:00+00:00",
            )
        )

    def list_recent(self, limit: int) -> list[AuditRecord]:
        return list(reversed(self.events))[:limit]

    def clear(self) -> None:
        self.events.clear()


class FakeUserDirectory:
    def __init__(self) -> None:
        self.users: list[UserRecord] = [UserRecord("u1", "alice", "a@x", True)]
        self._id = 1
        self.roles: list[tuple[str, str]] = []
        # rôles realm corp (nom -> description) ; builtin + un rôle custom
        self.realm_roles: dict[str, str | None] = {
            "copilot-user": "Accès app",
            "project-owner": None,
            "default-roles-architecto-corp": "technique",
            "beta-tester": "Accès anticipé",
        }
        # permissions attachées (attribut Keycloak `permissions`) par rôle
        self.realm_role_perms: dict[str, list[str]] = {}
        # utilisateurs portant chaque rôle realm (pour members_of_role)
        self.role_members: dict[str, list[UserRecord]] = {}

    async def list_users(self, max_results: int = 100) -> list[UserRecord]:
        return list(self.users)

    async def create_user(self, *, username: str, email: str) -> UserRecord:
        self._id += 1
        rec = UserRecord(f"u{self._id}", username, email, True)
        self.users.append(rec)
        return rec

    async def set_enabled(self, user_id: str, enabled: bool) -> None:
        for u in self.users:
            if u.id == user_id:
                u.enabled = enabled

    async def assign_realm_role(self, user_id: str, role: str) -> None:
        self.roles.append((user_id, role))

    async def list_realm_roles(self) -> list[tuple[str, str | None, list[str]]]:
        return [
            (name, desc, list(self.realm_role_perms.get(name, [])))
            for name, desc in self.realm_roles.items()
        ]

    async def create_realm_role(self, name: str, description: str | None = None) -> None:
        self.realm_roles[name] = description

    async def update_realm_role(
        self,
        name: str,
        *,
        new_name: str | None = None,
        description: str | None = None,
        permissions: list[str] | None = None,
    ) -> None:
        if description is not None:
            self.realm_roles[name] = description
        if permissions is not None:
            self.realm_role_perms[name] = list(permissions)
        if new_name is not None and new_name != name:
            self.realm_roles[new_name] = self.realm_roles.pop(name, None)
            if name in self.realm_role_perms:
                self.realm_role_perms[new_name] = self.realm_role_perms.pop(name)
            if name in self.role_members:
                self.role_members[new_name] = self.role_members.pop(name)

    async def delete_realm_role(self, name: str) -> None:
        self.realm_roles.pop(name, None)
        self.realm_role_perms.pop(name, None)

    async def members_of_role(self, name: str, max_results: int = 200) -> list[UserRecord]:
        return list(self.role_members.get(name, []))


def _service() -> tuple[ManagementService, FakeAuditStore]:
    orgs = FakeOrgStore()
    audit = FakeAuditStore()
    return ManagementService(orgs, FakeGrantStore(orgs), audit), audit


def _service_with_dir() -> tuple[ManagementService, FakeAuditStore, FakeUserDirectory]:
    orgs = FakeOrgStore()
    audit = FakeAuditStore()
    directory = FakeUserDirectory()
    return ManagementService(orgs, FakeGrantStore(orgs), audit, directory), audit, directory


def test_create_org_records_audit() -> None:
    svc, audit = _service()
    org = svc.create_org(actor_sub="admin-1", slug="acme", name="ACME", description="Team ACME")
    assert org.slug == "acme"
    assert org.description == "Team ACME"
    assert [e.action for e in audit.events] == ["org.create"]
    assert audit.events[0].actor_sub == "admin-1"
    assert audit.events[0].target == "acme"


def test_create_org_assigns_random_color_when_absent() -> None:
    from architecto.features.management.service import TEAM_COLOR_PALETTE

    svc, _ = _service()
    org = svc.create_org(actor_sub="a", slug="acme", name="ACME")
    assert org.color in TEAM_COLOR_PALETTE


def test_create_org_keeps_explicit_color() -> None:
    svc, _ = _service()
    org = svc.create_org(actor_sub="a", slug="acme", name="ACME", color="#123abc")
    assert org.color == "#123abc"


def test_create_org_duplicate_rejected() -> None:
    svc, _ = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    with pytest.raises(OrganizationExistsError):
        svc.create_org(actor_sub="a", slug="acme", name="ACME 2")


def test_grant_access_records_audit() -> None:
    svc, audit = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    grant = svc.grant_access(actor_sub="a", org_slug="acme", subject_sub="user-9", role="member")
    assert grant.org_slug == "acme"
    assert grant.subject_sub == "user-9"
    assert [e.action for e in audit.events] == ["org.create", "grant.create"]


def test_grant_on_missing_org_raises() -> None:
    svc, _ = _service()
    with pytest.raises(OrganizationNotFoundError):
        svc.grant_access(actor_sub="a", org_slug="ghost", subject_sub="u", role="member")


def test_grant_is_idempotent_updates_role() -> None:
    svc, _ = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    svc.grant_access(actor_sub="a", org_slug="acme", subject_sub="u", role="member")
    svc.grant_access(actor_sub="a", org_slug="acme", subject_sub="u", role="project-owner")
    grants = svc.list_grants("acme")
    assert len(grants) == 1
    assert grants[0].role == "project-owner"


def test_update_org_records_audit() -> None:
    svc, audit = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    org = svc.update_org(actor_sub="a", slug="acme", name="ACME Inc", description="desc")
    assert org.name == "ACME Inc"
    assert org.description == "desc"
    assert audit.events[-1].action == "org.update"


def test_update_missing_org_raises() -> None:
    svc, _ = _service()
    with pytest.raises(OrganizationNotFoundError):
        svc.update_org(actor_sub="a", slug="ghost", name="X")


def test_disable_org_records_audit() -> None:
    svc, audit = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    org = svc.update_org(actor_sub="a", slug="acme", enabled=False)
    assert org.enabled is False
    assert audit.events[-1].action == "org.disable"


def test_delete_requires_disabled_then_records_audit() -> None:
    svc, audit = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    # Une team active ne peut pas être supprimée directement.
    with pytest.raises(OrganizationActiveError):
        svc.delete_org(actor_sub="a", slug="acme")
    svc.update_org(actor_sub="a", slug="acme", enabled=False)
    svc.delete_org(actor_sub="a", slug="acme")
    assert svc.list_orgs() == []
    assert audit.events[-1].action == "org.delete"


def test_delete_missing_org_raises() -> None:
    svc, _ = _service()
    with pytest.raises(OrganizationNotFoundError):
        svc.delete_org(actor_sub="a", slug="ghost")


def test_revoke_access_records_audit() -> None:
    svc, audit = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    grant = svc.grant_access(actor_sub="a", org_slug="acme", subject_sub="u1", role="member")
    svc.revoke_access(actor_sub="a", grant_id=grant.id)
    assert svc.list_grants("acme") == []
    assert audit.events[-1].action == "grant.revoke"
    assert audit.events[-1].target == "acme:u1"


def test_revoke_missing_grant_raises() -> None:
    svc, _ = _service()
    with pytest.raises(GrantNotFoundError):
        svc.revoke_access(actor_sub="a", grant_id="999")


def test_list_audit_most_recent_first() -> None:
    svc, _ = _service()
    svc.create_org(actor_sub="a", slug="acme", name="ACME")
    svc.grant_access(actor_sub="a", org_slug="acme", subject_sub="u", role="member")
    actions = [e.action for e in svc.list_audit(10)]
    assert actions == ["grant.create", "org.create"]


# --- opérations utilisateurs (annuaire) -------------------------------------


async def test_invite_user_records_audit() -> None:
    svc, audit, directory = _service_with_dir()
    user = await svc.invite_user(actor_sub="admin-1", username="carol", email="c@x")
    assert user.username == "carol"
    assert user in directory.users
    assert audit.events[-1].action == "user.invite"
    assert audit.events[-1].target == user.id


async def test_set_user_enabled_records_audit() -> None:
    svc, audit, _ = _service_with_dir()
    await svc.set_user_enabled(actor_sub="a", user_id="u1", enabled=False)
    assert audit.events[-1].action == "user.disable"


async def test_assign_role_records_audit() -> None:
    svc, audit, directory = _service_with_dir()
    await svc.assign_role(actor_sub="a", user_id="u1", role="copilot-user")
    assert directory.roles == [("u1", "copilot-user")]
    assert audit.events[-1].action == "user.role"


async def test_user_ops_without_directory_raise() -> None:
    svc, _ = _service()
    with pytest.raises(DirectoryUnavailableError):
        await svc.list_users()


# --- rôles & permissions ----------------------------------------------------


async def test_list_roles_groups_by_realm_with_live_corp() -> None:
    svc, _, _ = _service_with_dir()
    groups = await svc.list_roles()
    realms = {g.realm: g for g in groups}
    assert set(realms) == {"architecto-manager", "architecto-corp"}
    # manager : lecture seule, rôles builtin
    assert realms["architecto-manager"].managed is False
    assert {r.name for r in realms["architecto-manager"].roles} == {
        "platform-admin",
        "user-manager",
        "auditor",
    }
    # corp : géré ; rôles builtin + live custom, sans les rôles techniques
    corp_names = {r.name for r in realms["architecto-corp"].roles}
    assert {"copilot-user", "project-owner", "beta-tester"} <= corp_names
    assert "default-roles-architecto-corp" not in corp_names
    beta = next(r for r in realms["architecto-corp"].roles if r.name == "beta-tester")
    assert beta.source == "keycloak" and beta.editable is True
    copilot = next(r for r in realms["architecto-corp"].roles if r.name == "copilot-user")
    assert copilot.source == "builtin" and copilot.editable is False


async def test_list_roles_without_directory_falls_back_to_builtin() -> None:
    svc, _ = _service()
    groups = await svc.list_roles()
    corp = next(g for g in groups if g.realm == "architecto-corp")
    assert {r.name for r in corp.roles} == {"copilot-user", "project-owner"}


async def test_create_corp_role_records_audit() -> None:
    svc, audit, directory = _service_with_dir()
    await svc.create_corp_role(actor_sub="a", name="qa", description="Testeurs QA")
    assert directory.realm_roles.get("qa") == "Testeurs QA"
    assert audit.events[-1].action == "role.create"
    assert audit.events[-1].target == "qa"


async def test_create_existing_corp_role_raises() -> None:
    svc, _, _ = _service_with_dir()
    with pytest.raises(RoleExistsError):
        await svc.create_corp_role(actor_sub="a", name="copilot-user")


async def test_delete_builtin_corp_role_is_protected() -> None:
    svc, _, _ = _service_with_dir()
    with pytest.raises(RoleProtectedError):
        await svc.delete_corp_role(actor_sub="a", name="copilot-user")


async def test_delete_unknown_corp_role_raises() -> None:
    svc, _, _ = _service_with_dir()
    with pytest.raises(RoleNotFoundError):
        await svc.delete_corp_role(actor_sub="a", name="ghost")


async def test_delete_custom_corp_role_records_audit() -> None:
    svc, audit, directory = _service_with_dir()
    await svc.delete_corp_role(actor_sub="a", name="beta-tester")
    assert "beta-tester" not in directory.realm_roles
    assert audit.events[-1].action == "role.delete"


async def test_update_custom_corp_role_sets_permissions_and_audits() -> None:
    svc, audit, directory = _service_with_dir()
    await svc.update_corp_role(
        actor_sub="a",
        name="beta-tester",
        description="Accès beta",
        permissions=["chat:use", "knowledge:read"],
    )
    assert directory.realm_roles["beta-tester"] == "Accès beta"
    assert directory.realm_role_perms["beta-tester"] == ["chat:use", "knowledge:read"]
    assert audit.events[-1].action == "role.update"
    # les permissions ressortent dans la vue
    groups = await svc.list_roles()
    corp = next(g for g in groups if g.realm == "architecto-corp")
    beta = next(r for r in corp.roles if r.name == "beta-tester")
    assert {p.key for p in beta.permissions} == {"chat:use", "knowledge:read"}


async def test_update_builtin_corp_role_name_or_description_is_protected() -> None:
    # Builtin : renommage et changement de description refusés (catalogue figé).
    svc, _, _ = _service_with_dir()
    with pytest.raises(RoleProtectedError):
        await svc.update_corp_role(actor_sub="a", name="copilot-user", description="x")
    with pytest.raises(RoleProtectedError):
        await svc.update_role(
            actor_sub="a", realm="architecto-corp", name="copilot-user", new_name="copilot2"
        )


async def test_update_builtin_corp_role_permissions_is_allowed() -> None:
    # Builtin : les permissions sont éditables ; l'override ressort dans la vue.
    svc, audit, directory = _service_with_dir()
    await svc.update_role(
        actor_sub="a",
        realm="architecto-corp",
        name="copilot-user",
        permissions=["app:use", "chat:use"],
    )
    assert directory.realm_role_perms["copilot-user"] == ["app:use", "chat:use"]
    assert audit.events[-1].action == "role.update"
    groups = await svc.list_roles()
    corp = next(g for g in groups if g.realm == "architecto-corp")
    copilot = next(r for r in corp.roles if r.name == "copilot-user")
    assert copilot.source == "builtin"
    assert copilot.editable is False
    assert copilot.permissions_editable is True
    assert {p.key for p in copilot.permissions} == {"app:use", "chat:use"}


def _service_with_both() -> tuple[ManagementService, FakeAuditStore, FakeUserDirectory]:
    """Service avec annuaires corp **et** manager (realm manager administrable)."""
    orgs = FakeOrgStore()
    audit = FakeAuditStore()
    corp = FakeUserDirectory()
    manager = FakeUserDirectory()
    manager.realm_roles = {
        "platform-admin": "Admin plateforme",
        "user-manager": "Gestion",
        "auditor": "Audit",
        "default-roles-architecto-manager": "technique",
    }
    manager.realm_role_perms = {}
    svc = ManagementService(orgs, FakeGrantStore(orgs), audit, corp, manager)
    return svc, audit, manager


async def test_update_builtin_manager_role_permissions_is_allowed() -> None:
    svc, audit, manager = _service_with_both()
    await svc.update_role(
        actor_sub="a",
        realm="architecto-manager",
        name="auditor",
        permissions=["dashboard:view", "audit:view", "roles:view"],
    )
    assert manager.realm_role_perms["auditor"] == ["dashboard:view", "audit:view", "roles:view"]
    assert audit.events[-1].action == "role.update"


async def test_update_platform_admin_dropping_roles_update_is_lockout() -> None:
    svc, _, _ = _service_with_both()
    with pytest.raises(RoleLockoutError):
        await svc.update_role(
            actor_sub="a",
            realm="architecto-manager",
            name="platform-admin",
            permissions=["dashboard:view"],  # sans roles:update
        )


async def test_update_platform_admin_keeping_roles_update_is_allowed() -> None:
    svc, _, manager = _service_with_both()
    await svc.update_role(
        actor_sub="a",
        realm="architecto-manager",
        name="platform-admin",
        permissions=["roles:update", "roles:view", "dashboard:view"],
    )
    assert "roles:update" in manager.realm_role_perms["platform-admin"]


async def test_update_unknown_corp_role_raises() -> None:
    svc, _, _ = _service_with_dir()
    with pytest.raises(RoleNotFoundError):
        await svc.update_corp_role(actor_sub="a", name="ghost", description="x")


async def test_update_corp_role_rejects_unknown_permission() -> None:
    svc, _, _ = _service_with_dir()
    with pytest.raises(RoleInvalidPermissionError):
        await svc.update_corp_role(actor_sub="a", name="beta-tester", permissions=["chat:use", "bogus"])


async def test_create_role_with_permissions_applies_them() -> None:
    svc, audit, directory = _service_with_dir()
    await svc.create_role(
        actor_sub="a",
        realm="architecto-corp",
        name="power-reader",
        description="Lecture avancée",
        permissions=["chat:use", "knowledge:read"],
    )
    assert directory.realm_roles.get("power-reader") == "Lecture avancée"
    assert directory.realm_role_perms["power-reader"] == ["chat:use", "knowledge:read"]
    assert audit.events[-1].action == "role.create"


async def test_create_role_rejects_unknown_permission() -> None:
    svc, _, directory = _service_with_dir()
    with pytest.raises(RoleInvalidPermissionError):
        await svc.create_role(
            actor_sub="a", realm="architecto-corp", name="bad", permissions=["bogus"]
        )
    # rien n'a été créé
    assert "bad" not in directory.realm_roles


async def test_role_members_returns_assigned_users() -> None:
    svc, _, directory = _service_with_dir()
    directory.role_members["beta-tester"] = [UserRecord("u1", "alice", "a@x", True)]
    members = await svc.role_members(realm="architecto-corp", name="beta-tester")
    assert [u.username for u in members] == ["alice"]


async def test_update_role_renames_and_audits() -> None:
    svc, audit, directory = _service_with_dir()
    await svc.update_role(
        actor_sub="a", realm="architecto-corp", name="beta-tester", new_name="beta"
    )
    assert "beta" in directory.realm_roles
    assert "beta-tester" not in directory.realm_roles
    assert audit.events[-1].action == "role.update"
    assert audit.events[-1].target == "beta"


async def test_update_role_rename_to_builtin_is_protected() -> None:
    svc, _, _ = _service_with_dir()
    with pytest.raises(RoleProtectedError):
        await svc.update_role(
            actor_sub="a", realm="architecto-corp", name="beta-tester", new_name="copilot-user"
        )


async def test_update_role_rename_collision_raises() -> None:
    svc, _, directory = _service_with_dir()
    directory.realm_roles["other-custom"] = "x"
    with pytest.raises(RoleExistsError):
        await svc.update_role(
            actor_sub="a", realm="architecto-corp", name="beta-tester", new_name="other-custom"
        )
