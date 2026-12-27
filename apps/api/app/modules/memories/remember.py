"""Deciding what to remember from a message.

Runs after the reply has been delivered. The model proposes changes to the numbered list of
what is stored, and the code decides which of them are allowed. Two rules do not depend on the
model following its instructions: nothing private is stored unless the person asked for it, and
nothing is forgotten unless they asked.
"""

from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.db.models.conversations import Message
from app.db.models.identity import Profile, User
from app.db.models.memory import Memory
from app.db.session import session_for_user
from app.modules.memories.schemas import FACT_LENGTH, one_line
from app.modules.memories.service import is_paused, load_memories, memory_limit
from app.modules.threads.prompt import active_template, load_history, local_time, render
from app.providers.base import GenerationRequest, Turn
from app.providers.registry import generate as call_provider

logger = get_logger(__name__)

MEMORY_PROMPT_NAME = "bella.memory"

# Enough for "yes, remember that" to make sense: the exchange before it.
_HISTORY_TURNS = 3
_EARLIER_CHARS = 1_000


# Every field is required, because optional ones make the model's answer less reliable. No
# docstrings: the model would be sent them.
class Change(BaseModel):
    action: Literal["add", "replace", "forget"]
    number: int
    fact: str
    asked: bool
    private: bool


class Changes(BaseModel):
    changes: list[Change]


def _conversation(history: list[Message], addressed_name: str) -> str:
    *earlier, latest = history
    lines = [
        f"{addressed_name if row.role == 'user' else 'Bella'}: {row.content[:_EARLIER_CHARS]}"
        for row in earlier
    ]
    return "\n\n".join(["EARLIER", *lines, f"LATEST MESSAGE\n{latest.content}"])


async def maybe_remember(
    settings: Settings, *, user_id: uuid.UUID, thread_id: uuid.UUID, upto_seq: int
) -> None:
    """Store, correct or forget what the newest message up to `upto_seq` calls for."""
    async with session_for_user(user_id) as db:
        if await is_paused(db, user_id):
            return
        history = await load_history(
            db, thread_id=thread_id, user_id=user_id, upto_seq=upto_seq, limit=_HISTORY_TURNS
        )
        if not history or history[-1].role != "user":
            return

        stored = await load_memories(db, user_id)
        user = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
        preferred_name = (
            await db.execute(select(Profile.preferred_name).where(Profile.user_id == user_id))
        ).scalar_one_or_none()
        addressed_name = preferred_name or "the person"
        version = await active_template(db, MEMORY_PROMPT_NAME)

    request = GenerationRequest(
        system=render(
            version.template,
            addressed_name=addressed_name,
            local_time=local_time(user.timezone),
            memories=[memory.content for memory in stored],
        ),
        turns=[Turn(role="user", content=_conversation(history, addressed_name))],
        model=settings.llm_model,
        max_output_tokens=settings.llm_memory_max_output_tokens,
        temperature=0.0,
        json_schema=Changes.model_json_schema(),
    )
    try:
        result = await call_provider(settings, request)
        proposed = Changes.model_validate_json(result.text)
    except AppError as exc:
        logger.warning("remembering_failed", code=exc.code)
        return
    except ValidationError:
        # Without its details, which quote the conversation.
        logger.warning("remembering_unreadable", finish_reason=result.finish_reason)
        return

    if proposed.changes:
        async with session_for_user(user_id) as db:
            await _apply(db, proposed.changes, numbered=stored, message=history[-1])


async def _apply(
    db: AsyncSession, changes: list[Change], *, numbered: list[Memory], message: Message
) -> None:
    # Read again: one may have been changed or deleted in My Memory while the model was thinking.
    # If the conversation was deleted meanwhile, the foreign key refuses what came out of it.
    current = {memory.id: memory for memory in await load_memories(db, message.user_id)}
    known = {memory.content.casefold() for memory in current.values()}
    limit = await memory_limit(db, message.user_id)
    count = len(current)
    saved = 0

    for change in changes:
        old = None
        if change.action != "add":
            if not 1 <= change.number <= len(numbered):
                continue
            old = current.get(numbered[change.number - 1].id)
            if old is None:
                continue

        if change.action == "forget":
            if old is not None and change.asked:
                await db.delete(current.pop(old.id))
                count -= 1
                saved += 1
            continue

        fact = one_line(change.fact)
        if not fact or len(fact) > FACT_LENGTH or fact.casefold() in known:
            continue
        # A private one that is already stored was asked for, so it may be kept up to date.
        was_private = old is not None and old.sensitivity == "high"
        if change.private and not (change.asked or was_private):
            logger.info("private_fact_not_stored")
            continue

        if old is None:
            if count >= limit:
                logger.info("memory_full", limit=limit)
                continue
            old = Memory(user_id=message.user_id, kind="fact")
            db.add(old)
            count += 1
        old.content = fact
        old.source = "user_explicit" if change.asked else "extracted"
        old.source_message_id = message.id
        old.sensitivity = "high" if change.private or was_private else "normal"
        known.add(fact.casefold())
        saved += 1

    logger.info("memories_changed", proposed=len(changes), saved=saved)
