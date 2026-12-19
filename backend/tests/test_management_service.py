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
)


class FakeOrgStore:
    def __init__(self) -> None:
        self.items: list[OrgRecord] = []
        self._id = 0

    def create(self, slug: str, name: str, description: str | None = None) -> OrgRecord:
        self._id += 1
        rec = OrgRecord(id=str(self._id), slug=slug, name=name, description=description)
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
