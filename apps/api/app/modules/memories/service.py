"""Reads and writes for what Bella remembers about the signed-in person."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.core.logging import get_logger
from app.db.models.identity import MEMORIES_LIMIT, UserQuota
from app.db.models.memory import Memory
from app.db.models.system import Consent
from app.modules.memories.schemas import MemoryListResponse, MemoryResponse, MemoryUpdate

logger = get_logger(__name__)


async def load_memories(db: AsyncSession, user_id: uuid.UUID) -> list[Memory]:
    """All of them, oldest first.

    shortcut: every one goes into every prompt, which the limit of 100 keeps affordable; pick
    the relevant ones by embedding when people need more than that.
    """
    rows = await db.execute(
        select(Memory).where(Memory.user_id == user_id).order_by(Memory.created_at, Memory.id)
    )
    return list(rows.scalars())


async def memory_limit(db: AsyncSession, user_id: uuid.UUID) -> int:
    limit = (
        await db.execute(select(UserQuota.memories_limit).where(UserQuota.user_id == user_id))
    ).scalar_one_or_none()
    return MEMORIES_LIMIT if limit is None else limit


async def is_paused(db: AsyncSession, user_id: uuid.UUID) -> bool:
    """Whether they have switched remembering off. The privacy notice says that it starts on."""
    granted = (
        await db.execute(
            select(Consent.granted)
            .where(Consent.user_id == user_id, Consent.kind == "memory_storage")
            .order_by(Consent.granted_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return granted is False


async def list_memories(db: AsyncSession, user_id: uuid.UUID) -> MemoryListResponse:
    """Everything, newest first. The limit keeps it to one page."""
    memories = await load_memories(db, user_id)
    return MemoryListResponse(
        items=[MemoryResponse.model_validate(memory) for memory in reversed(memories)],
        limit=await memory_limit(db, user_id),
        paused=await is_paused(db, user_id),
    )


async def _get_memory(db: AsyncSession, user_id: uuid.UUID, memory_id: uuid.UUID) -> Memory:
    memory = (
        await db.execute(select(Memory).where(Memory.id == memory_id, Memory.user_id == user_id))
    ).scalar_one_or_none()
    if memory is None:
        raise NotFoundError("Bella does not remember that any more.", code="memory_not_found")
    return memory


async def update_memory(
    db: AsyncSession, user_id: uuid.UUID, memory_id: uuid.UUID, patch: MemoryUpdate
) -> MemoryResponse:
    memory = await _get_memory(db, user_id, memory_id)
    memory.content = patch.content
    memory.source = "user_explicit"
    await db.flush()
    logger.info("memory_updated")
    return MemoryResponse.model_validate(memory)


async def delete_memory(db: AsyncSession, user_id: uuid.UUID, memory_id: uuid.UUID) -> None:
    """For good: a memory somebody asked Bella to forget is not kept under another name."""
    await db.delete(await _get_memory(db, user_id, memory_id))
    await db.flush()
    logger.info("memory_deleted")
