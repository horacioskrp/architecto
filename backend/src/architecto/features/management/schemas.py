from pydantic import BaseModel, Field


class OrgIn(BaseModel):
    slug: str = Field(min_length=1, max_length=255)
    name: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)


class OrgOut(BaseModel):
    id: str
    slug: str
    name: str
    description: str | None = None


class OrgsList(BaseModel):
    organizations: list[OrgOut]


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


class UsersList(BaseModel):
    users: list[UserOut]


class UserInviteIn(BaseModel):
    username: str = Field(min_length=1, max_length=255)
    email: str = Field(min_length=3, max_length=255)


class UserEnabledIn(BaseModel):
    enabled: bool


class UserRoleIn(BaseModel):
    role: str = Field(min_length=1, max_length=64)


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
