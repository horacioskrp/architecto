from fastapi import APIRouter

from architecto.features.chat.router import router as chat_router
from architecto.features.health.router import router as health_router
from architecto.features.identity.router import router as identity_router
from architecto.features.knowledge.router import router as knowledge_router
from architecto.features.management.knowledge_router import router as management_knowledge_router
from architecto.features.management.router import router as management_router
from architecto.features.memory.router import router as memory_router
from architecto.features.models.router import corp_router as models_corp_router
from architecto.features.models.router import router as models_router
from architecto.features.usage.router import router as usage_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(identity_router)
api_router.include_router(chat_router)
api_router.include_router(knowledge_router)
api_router.include_router(memory_router)
api_router.include_router(management_router)
api_router.include_router(management_knowledge_router)
api_router.include_router(usage_router)
api_router.include_router(models_router)
api_router.include_router(models_corp_router)
