from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from architecto.core.db import Base


class ModelConfig(Base):
    """Override d'administration d'un **modèle de chat** d'un provider.

    Le **catalogue** des modèles connus vit dans le code (`core/llm/catalog.py`) ;
    cette table ne stocke que ce que l'admin décide par-dessus : `enabled`
    (activé pour les utilisateurs), `is_default` (modèle par défaut global, un
    seul à la fois, garanti par le service) et les modèles **custom** ajoutés à la
    main (`custom=True`, avec leur `label`). Une ligne par `(provider, model_id)`.
    """

    __tablename__ = "model_config"
    __table_args__ = (UniqueConstraint("provider", "model_id", name="uq_model_config"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    provider: Mapped[str] = mapped_column(String(32), index=True)
    model_id: Mapped[str] = mapped_column(String(128))
    label: Mapped[str | None] = mapped_column(String(128), nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    custom: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    updated_by: Mapped[str] = mapped_column(String(255), default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
