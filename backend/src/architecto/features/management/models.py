from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from architecto.core.db import Base


class Organization(Base):
    """Organisation cliente — unité de cloisonnement multi-tenant (scope `org_id`)."""

    __tablename__ = "organizations"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Couleur d'identité de la team (hex `#RRGGBB`). Choisie à la création
    # (sélecteur ou aléatoire). `NULL` pour les anciennes teams non migrées.
    color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    # Une team désactivée est un préalable à la suppression (flux désactiver → supprimer).
    enabled: Mapped[bool] = mapped_column(Boolean, server_default="true", default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class AccessGrant(Base):
    """Rattachement d'un utilisateur (sub Keycloak) à une organisation, avec un rôle.

    Porte les droits applicatifs que Keycloak ne modélise pas (appartenance à une
    org, entitlement). Un même sujet ne peut avoir qu'une entrée par organisation.
    """

    __tablename__ = "access_grants"
    __table_args__ = (UniqueConstraint("org_id", "subject_sub", name="uq_grant_org_subject"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    subject_sub: Mapped[str] = mapped_column(String(255), index=True)
    role: Mapped[str] = mapped_column(String(64), default="member")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class AuditEvent(Base):
    """Trace append-only d'une action de gestion (jamais mise à jour ni supprimée)."""

    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    actor_sub: Mapped[str] = mapped_column(String(255), index=True)
    action: Mapped[str] = mapped_column(String(64), index=True)
    target: Mapped[str] = mapped_column(String(255), default="")
    realm: Mapped[str] = mapped_column(String(32), default="manager")
    detail: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
