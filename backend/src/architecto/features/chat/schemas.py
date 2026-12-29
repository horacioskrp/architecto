from pydantic import BaseModel, Field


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
