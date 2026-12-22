from pydantic import BaseModel


class Me(BaseModel):
    """Identité corp courante : rôles + permissions effectives (gating du client)."""

    sub: str
    realm: str
    roles: list[str]
    permissions: list[str]
