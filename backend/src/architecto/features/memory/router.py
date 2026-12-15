from fastapi import APIRouter, Depends, Query

from architecto.features.identity import CurrentUser, require_corp_user
from architecto.features.memory.adapters import SqlDecisionStore
from architecto.features.memory.schemas import (
    DecisionOut,
    DecisionsList,
    ProjectOut,
    ProjectsList,
)

# Mur d'authentification : la mémoire (décisions/ADR) exige un utilisateur corp.
# Les lectures sont cloisonnées par l'organisation de l'utilisateur (`org_scope`).
router = APIRouter(
    prefix="/memory",
    tags=["memory"],
    dependencies=[Depends(require_corp_user)],
)


@router.get("/projects", response_model=ProjectsList)
async def list_projects(
    user: CurrentUser = Depends(require_corp_user),  # noqa: B008 — dépendance FastAPI
) -> ProjectsList:
    """Projets de l'organisation ayant des décisions (les plus récents d'abord)."""
    projects = SqlDecisionStore().list_projects(org_id=user.org_scope)
    return ProjectsList(
        projects=[
            ProjectOut(slug=p.slug, name=p.name, decision_count=p.decision_count)
            for p in projects
        ]
    )


@router.get("/decisions", response_model=DecisionsList)
async def list_decisions(
    project: str = Query(..., min_length=1),
    user: CurrentUser = Depends(require_corp_user),  # noqa: B008 — dépendance FastAPI
) -> DecisionsList:
    """Décisions d'architecture (ADR) d'un projet, les plus récentes d'abord."""
    decisions = SqlDecisionStore().list_by_project(project, org_id=user.org_scope)
    return DecisionsList(
        decisions=[
            DecisionOut(
                id=d.id,
                title=d.title,
                status=d.status,
                context=d.context,
                decision=d.decision,
                consequences=d.consequences,
            )
            for d in decisions
        ]
    )
