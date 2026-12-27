"""`/memories`: what Bella remembers, for the person it is about to see, correct and delete.

New ones come out of the conversation (see `remember.py`). Remembering is switched off and on
with the `memory_storage` consent under `/me/consents`.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Response, status

from app.core.deps import CurrentUser, ScopedSession
from app.modules.memories import service
from app.modules.memories.schemas import MemoryListResponse, MemoryResponse, MemoryUpdate

router = APIRouter()


@router.get("", response_model=MemoryListResponse, summary="Everything Bella remembers")
async def list_memories(db: ScopedSession, principal: CurrentUser) -> MemoryListResponse:
    return await service.list_memories(db, principal.user_id)


@router.patch("/{memory_id}", response_model=MemoryResponse, summary="Correct a memory")
async def update_memory(
    memory_id: uuid.UUID, patch: MemoryUpdate, db: ScopedSession, principal: CurrentUser
) -> MemoryResponse:
    return await service.update_memory(db, principal.user_id, memory_id, patch)


@router.delete(
    "/{memory_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Forget a memory for good"
)
async def delete_memory(
    memory_id: uuid.UUID, db: ScopedSession, principal: CurrentUser
) -> Response:
    await service.delete_memory(db, principal.user_id, memory_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
