"""Gestion de la base de connaissances **côté admin** (console Manager).

Un administrateur de plateforme alimente et gère la base pour le compte des
employés : soit la **KB entreprise** partagée par tous (`scope=global`), soit
celle d'une **team** précise (`scope=<slug>`). Toutes les routes exigent un rôle
`require_manager` et journalisent les mutations (audit append-only).

On réutilise l'ingestor et les stores de la feature `knowledge` (import
intra-couche autorisé) ; la **résolution du scope** et l'**audit** passent par
`ManagementService`.
"""

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile

from architecto.core.config import settings
from architecto.features.identity import CurrentUser, require_manager
from architecto.features.knowledge.ingestion.adapters import PGVectorIndex, SqlDocumentStore
from architecto.features.knowledge.ingestion.chunking import chunk_id
from architecto.features.knowledge.ingestion.ingestor import Ingestor
from architecto.features.knowledge.ingestion.jobs import SqlIngestionJobStore
from architecto.features.knowledge.ingestion.loaders import LoadedDocument, load_bytes
from architecto.features.knowledge.ingestion.queue import TaskQueue, get_task_queue
from architecto.features.knowledge.ingestion.revise import (
    SourceNotFoundError,
    TargetExistsError,
    move_source,
    retitle_source,
)
from architecto.features.knowledge.schemas import IngestResult
from architecto.features.management.schemas import (
    ChunkOut,
    IngestionAccepted,
    IngestionJobOut,
    IngestionJobsList,
    ManagedSourceOut,
    ManagedSourcesList,
    SourceDetail,
    SourceEditIn,
)
from architecto.features.management.service import (
    ManagementService,
    OrganizationNotFoundError,
    get_management_service,
)

# Rôles autorisés (mêmes que la gestion users/orgs).
MANAGE_ROLES = ("user-manager", "platform-admin")

router = APIRouter(prefix="/management/knowledge", tags=["management"])


def _make_ingestor() -> Ingestor:
    return Ingestor(SqlDocumentStore(), PGVectorIndex())


def _resolve_scope(service: ManagementService, scope: str) -> str:
    """Résout le scope ou lève 404 si la team n'existe pas."""
    try:
        return service.resolve_knowledge_scope(scope)
    except OrganizationNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Team inconnue.") from exc


def _job_out(j) -> IngestionJobOut:  # j: JobRecord
    return IngestionJobOut(
        id=j.id,
        scope=j.org_id,
        status=j.status,
        created_by=j.created_by,
        files=j.files,
        processed=j.processed,
        skipped_unchanged=j.skipped_unchanged,
        skipped_empty=j.skipped_empty,
        chunks=j.chunks,
        rejected=j.rejected,
        error=j.error,
        created_at=j.created_at,
        started_at=j.started_at,
        finished_at=j.finished_at,
    )


@router.post("/ingest", response_model=IngestResult | IngestionAccepted)
async def ingest(
    response: Response,
    files: list[UploadFile] = File(...),  # noqa: B008
    scope: str = Form("global"),
    user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
    queue: TaskQueue = Depends(get_task_queue),  # noqa: B008
) -> IngestResult | IngestionAccepted:
    """Ingère des documents (`.md`, `.txt`, `.pdf`) dans le scope demandé.

    `scope` = `"global"` (KB entreprise, lue par tous) ou le slug d'une team.
    Par défaut (`KNOWLEDGE_ASYNC_INGEST=true`) le traitement part en **arrière-plan**
    (worker arq) : réponse `202` avec un `job_id` à suivre via `/ingest/jobs/{id}`.
    En mode synchrone, répond `200` avec le bilan complet. Idempotent par nom de
    fichier (contenu identique ignoré, modifié remplacé).
    """
    org_id = _resolve_scope(service, scope)
    limit = settings.knowledge
    if len(files) > limit.max_files:
        raise HTTPException(status_code=413, detail=f"Trop de fichiers (max {limit.max_files}).")

    if settings.knowledge.async_ingest:
        # On ne garde que le garde-fou de taille ici ; tout le travail lourd
        # (chargement/chunking/embedding) est fait par le worker.
        staged: list[tuple[str, bytes]] = []
        rejected: list[str] = []
        for upload in files:
            name = upload.filename or "sans-nom"
            data = await upload.read()
            if len(data) > limit.max_upload_bytes:
                rejected.append(f"{name} (trop volumineux)")
                continue
            staged.append((name, data))
        job_id = SqlIngestionJobStore().create(
            org_id=org_id, created_by=user.sub, files=staged, rejected=rejected
        )
        await queue.enqueue_ingestion(job_id)
        service.audit_knowledge(
            actor_sub=user.sub,
            action="knowledge.ingest",
            scope=org_id,
            detail=f"job={job_id} enqueued files={len(staged)}",
        )
        response.status_code = 202
        return IngestionAccepted(job_id=job_id, status="pending")

    # --- Repli synchrone (flag off / tests) ---
    docs: list[LoadedDocument] = []
    rejected = []
    for upload in files:
        name = upload.filename or "sans-nom"
        data = await upload.read()
        if len(data) > limit.max_upload_bytes:
            rejected.append(f"{name} (trop volumineux)")
            continue
        doc = load_bytes(name, data)
        if doc is None:
            rejected.append(f"{name} (non supporté ou vide)")
            continue
        docs.append(doc)

    summary = _make_ingestor().ingest_documents(docs, org_id=org_id, ingested_by=user.sub)
    service.audit_knowledge(
        actor_sub=user.sub,
        action="knowledge.ingest",
        scope=org_id,
        detail=f"processed={summary.processed} chunks={summary.chunks}",
    )
    return IngestResult(
        processed=summary.processed,
        skipped_unchanged=summary.skipped_unchanged,
        skipped_empty=summary.skipped_empty,
        chunks=summary.chunks,
        rejected=rejected,
    )


@router.get("/ingest/jobs", response_model=IngestionJobsList)
async def list_jobs(
    scope: str | None = Query(None),
    _user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> IngestionJobsList:
    """Jobs d'ingestion, toutes portées (ou filtrés par `scope`)."""
    org_id = None if scope is None else _resolve_scope(service, scope)
    jobs = SqlIngestionJobStore().list(org_id=org_id)
    return IngestionJobsList(jobs=[_job_out(j) for j in jobs])


@router.get("/ingest/jobs/{job_id}", response_model=IngestionJobOut)
async def get_job(
    job_id: int,
    _user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
) -> IngestionJobOut:
    """État d'un job d'ingestion."""
    job = SqlIngestionJobStore().get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job inconnu.")
    return _job_out(job)


@router.get("/sources", response_model=ManagedSourcesList)
async def list_sources(
    scope: str | None = Query(None),
    _user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> ManagedSourcesList:
    """Liste les sources. Sans `scope` → **toutes les portées** (vue admin) ;
    avec `scope` → la KB entreprise ou une team précise."""
    store = SqlDocumentStore()
    infos = store.list_every() if scope is None else store.list_all(org_id=_resolve_scope(service, scope))
    return ManagedSourcesList(
        sources=[
            ManagedSourceOut(
                source=i.source,
                title=i.title,
                chunk_count=i.chunk_count,
                scope=i.org_id,
                ingested_by=i.ingested_by,
                updated_at=i.updated_at,
            )
            for i in infos
        ]
    )


@router.get("/sources/detail", response_model=SourceDetail)
async def source_detail(
    source: str,
    scope: str = Query("global"),
    _user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> SourceDetail:
    """Métadonnées d'une source + le texte de ses chunks indexés."""
    org_id = _resolve_scope(service, scope)
    store = SqlDocumentStore()
    detail = store.detail(source, org_id=org_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Source inconnue.")
    chunks = PGVectorIndex().fetch(source, org_id=org_id, chunk_count=detail.chunk_count)
    return SourceDetail(
        source=detail.source,
        title=detail.title,
        scope=detail.org_id,
        chunk_count=detail.chunk_count,
        content_hash=detail.content_hash,
        ingested_by=detail.ingested_by,
        created_at=detail.created_at,
        updated_at=detail.updated_at,
        chunks=[ChunkOut(index=c.index, text=c.text) for c in chunks],
    )


@router.patch("/sources", status_code=204)
async def edit_source(
    payload: SourceEditIn,
    source: str,
    scope: str = Query("global"),
    user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Édite une source : renomme le titre et/ou **déplace** sa portée.

    Les deux sont optionnels mais au moins un est requis. Le déplacement réindexe
    les chunks dans la portée cible (409 si une source de même nom y existe déjà).
    """
    if payload.title is None and payload.scope is None:
        raise HTTPException(status_code=400, detail="Rien à modifier (titre ou portée requis).")

    org_id = _resolve_scope(service, scope)
    store = SqlDocumentStore()
    index = PGVectorIndex()
    changes: list[str] = []

    try:
        if payload.title is not None:
            retitle_source(store, index, source, org_id=org_id, title=payload.title)
            changes.append(f"title={payload.title}")
        if payload.scope is not None:
            target = _resolve_scope(service, payload.scope)
            if target != org_id:
                move_source(store, index, source, from_org=org_id, to_org=target)
                changes.append(f"scope={org_id}->{target}")
    except SourceNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Source inconnue.") from exc
    except TargetExistsError as exc:
        raise HTTPException(
            status_code=409, detail="Une source de même nom existe déjà dans la portée cible."
        ) from exc

    if changes:
        service.audit_knowledge(
            actor_sub=user.sub,
            action="knowledge.update",
            scope=org_id,
            detail=f"source={source} " + " ".join(changes),
        )


@router.delete("/sources", status_code=204)
async def delete_source(
    source: str,
    scope: str = Query("global"),
    user: CurrentUser = Depends(require_manager(*MANAGE_ROLES)),  # noqa: B008
    service: ManagementService = Depends(get_management_service),  # noqa: B008
) -> None:
    """Supprime une source d'un scope et ses chunks vectoriels."""
    org_id = _resolve_scope(service, scope)
    store = SqlDocumentStore()
    chunk_count = store.remove(source, org_id=org_id)
    if chunk_count is None:
        raise HTTPException(status_code=404, detail="Source inconnue.")
    PGVectorIndex().delete([chunk_id(source, i, org_id=org_id) for i in range(chunk_count)])
    service.audit_knowledge(
        actor_sub=user.sub, action="knowledge.delete", scope=org_id, detail=f"source={source}"
    )
