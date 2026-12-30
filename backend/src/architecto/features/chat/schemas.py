from pydantic import BaseModel, Field, field_validator

# Garde-fous des pièces jointes image (data URLs base64) : nombre et taille max.
# ~4 Mo de data URL ≈ ~3 Mo d'image décodée — raisonnable pour la vision et la
# persistance locale côté client.
MAX_IMAGES = 6
MAX_IMAGE_CHARS = 4 * 1024 * 1024


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, description="Message de l'utilisateur")
    thread_id: str = Field("default", description="Identifiant de conversation (mémoire)")
    project: str = Field("", description="Slug du projet (scope la mémoire long terme)")
    workspace: str = Field(
        "", description="Nom du dossier de projet associé (active les outils fichier)"
    )
    model: str | None = Field(
        default=None,
        description=(
            "Modèle choisi, au format 'provider:model_id'. Résolu serveur contre les "
            "modèles activés ; vide/invalide → modèle par défaut."
        ),
    )
    images: list[str] | None = Field(
        default=None,
        description=(
            "Images en entrée (data URLs base64 'data:image/...;base64,...'), envoyées "
            f"au modèle vision. Au plus {MAX_IMAGES} images, chacune ≤ {MAX_IMAGE_CHARS} "
            "caractères. Refusées si le modèle résolu n'est pas vision."
        ),
    )

    @field_validator("images")
    @classmethod
    def _check_images(cls, value: list[str] | None) -> list[str] | None:
        if not value:
            return value
        if len(value) > MAX_IMAGES:
            raise ValueError(f"Au plus {MAX_IMAGES} images par message.")
        for item in value:
            if not item.startswith("data:image/"):
                raise ValueError("Chaque image doit être une data URL 'data:image/...'.")
            if len(item) > MAX_IMAGE_CHARS:
                raise ValueError("Image trop volumineuse.")
        return value


class ChatResponse(BaseModel):
    thread_id: str
    answer: str


class ResumeRequest(BaseModel):
    """Reprise d'un tour interrompu : résultat d'une opération fichier exécutée par
    le client, renvoyé à l'agent pour continuer la boucle."""

    thread_id: str = Field(..., description="Identifiant de conversation à reprendre")
    result: str = Field(..., description="Résultat (texte) de l'opération fichier du client")
    project: str = Field("", description="Slug du projet (scope la mémoire long terme)")
    model: str | None = Field(
        default=None, description="Modèle du tour, 'provider:model_id' (résolu serveur)."
    )
