"""The versioned API surface.

Module routers are mounted here and nowhere else, so the full contract is readable in one
screen. Endpoints land as their phases ship — see docs/09-migration-roadmap.md.
"""

from __future__ import annotations

from fastapi import APIRouter

from app.modules.auth.router import router as auth_router
from app.modules.feedback.router import router as feedback_router
from app.modules.me.router import router as me_router
from app.modules.memories.router import router as memories_router
from app.modules.threads.router import router as threads_router
from app.modules.threads.router import search_router
from app.modules.tools.router import router as tools_router

api_router = APIRouter()

# Phase 2 — identity, profile, relationships, consents
api_router.include_router(auth_router, prefix="/auth", tags=["auth"])
api_router.include_router(me_router, prefix="/me", tags=["profile"])

# Phase 3 — threads, messages, streaming, search
api_router.include_router(threads_router, prefix="/threads", tags=["conversations"])
api_router.include_router(search_router, prefix="/search", tags=["search"])

# Phase 4 — memory
api_router.include_router(memories_router, prefix="/memories", tags=["memory"])

# Phase 5 — files, voice, tools
# api_router.include_router(files.router, prefix="/files", tags=["files"])
# api_router.include_router(voice.router, prefix="/voice", tags=["voice"])
api_router.include_router(tools_router, prefix="/tools", tags=["tools"])

# Phase 6 — feedback
api_router.include_router(feedback_router, prefix="/feedback", tags=["feedback"])

# Phase 7 — privacy and admin
# api_router.include_router(privacy.router, prefix="/privacy", tags=["privacy"])
# api_router.include_router(admin.router, prefix="/admin", tags=["admin"])
