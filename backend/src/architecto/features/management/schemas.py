from pydantic import BaseModel, Field


class OrgIn(BaseModel):
    slug: str = Field(min_length=1, max_length=255)
    name: str = Field(min_length=1, max_length=255)


class OrgOut(BaseModel):
    id: str
    slug: str
    name: str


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
