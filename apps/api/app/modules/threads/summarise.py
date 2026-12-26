"""Rolling summarisation.

A conversation that outgrows the context budget has to lose something. The choice is
between dropping the oldest turns — which is what the legacy client did, silently, on every
reload — and compressing them into a summary that travels with the thread.

Timing matters as much as the compression. This runs **after** a reply has been delivered,
not before, and it triggers at 70% of budget rather than at 100%. Both are the same
decision: the turn that crosses the line should not be the turn that pays for the summary.
By the time the budget is genuinely tight, the summary is already there.

There are two budgets, tokens and turns, because the prompt is cut at whichever comes first.
A chat of short messages reaches the turn limit long before the token one.

`threads.summary_upto_seq` is the watermark. Turns at or below it are represented by the
summary and are not also sent verbatim — sending both makes the model read one exchange
twice and treat the repetition as emphasis.
"""

from __future__ import annotations

import uuid

from sqlalchemy import select, update

from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.db.models.conversations import Message, Thread
from app.db.models.identity import Profile
from app.db.session import session_for_user
from app.modules.threads.prompt import active_template, load_history, render, to_turns
from app.providers.base import GenerationRequest, Turn
from app.providers.registry import generate as call_provider
from app.providers.tokens import estimate_prompt_tokens, estimate_turn_tokens

logger = get_logger(__name__)

SUMMARY_PROMPT_NAME = "bella.summary"

# Never compress the most recent exchanges, however large they are. The turn just answered
# and the one before it are what "what were we just saying" means.
_ALWAYS_VERBATIM_TURNS = 4


def _budget(settings: Settings, ratio: float) -> int:
    return int(settings.llm_context_budget_tokens * ratio)


def _split_at_target(
    messages: list[Message], settings: Settings
) -> tuple[list[Message], list[Message]]:
    """Split into `(to_compress, to_keep_verbatim)`.

    Walks backwards accumulating the tail until the target is reached; everything older is
    the compression candidate.
    """
    target = _budget(settings, settings.llm_summary_target_ratio)
    max_turns = int(settings.llm_history_turns * settings.llm_summary_target_ratio)
    keep: list[Message] = []
    used = 0

    for message in reversed(messages):
        cost = estimate_turn_tokens(Turn(role="user", content=message.content))
        full = used + cost > target or len(keep) >= max_turns
        if full and len(keep) >= _ALWAYS_VERBATIM_TURNS:
            break
        keep.append(message)
        used += cost

    keep.reverse()
    compress = messages[: len(messages) - len(keep)]
    return compress, keep


def _transcript(messages: list[Message], addressed_name: str) -> str:
    lines = []
    for message in messages:
        speaker = addressed_name if message.role == "user" else "Bella"
        lines.append(f"{speaker}: {message.content}")
    return "\n\n".join(lines)


async def maybe_summarise(
    settings: Settings,
    *,
    user_id: uuid.UUID,
    thread_id: uuid.UUID,
    force: bool = False,
) -> bool:
    """Compress older turns if the verbatim tail has grown past the trigger.

    Returns whether anything was written. Failures are swallowed: a summary that could not
    be produced is a degraded next turn, not a reason to fail the reply that just
    succeeded.
    """
    async with session_for_user(user_id) as db:
        thread = (
            await db.execute(
                select(Thread).where(Thread.id == thread_id, Thread.user_id == user_id)
            )
        ).scalar_one_or_none()
        if thread is None:  # pragma: no cover — caller just generated into it
            return False

        # Everything the summary does not cover yet, with no limit. The watermark moves past
        # all of it, so a turn left out here would be in neither the summary nor the prompt.
        messages = await load_history(
            db,
            thread_id=thread_id,
            user_id=user_id,
            upto_seq=thread.message_count + 1,
            after_seq=thread.summary_upto_seq,
        )
        # `force` still respects the verbatim floor. Compressing a four-turn conversation on
        # request would replace the actual words with a description of them for no gain.
        if len(messages) <= _ALWAYS_VERBATIM_TURNS:
            return False

        trigger = settings.llm_summary_trigger_ratio
        over_trigger = (
            estimate_prompt_tokens("", to_turns(messages)) >= _budget(settings, trigger)
            or len(messages) >= settings.llm_history_turns * trigger
        )
        if not (force or over_trigger):
            return False

        compress, _keep = _split_at_target(messages, settings)
        if force and not compress:
            # Under the target, so the split kept everything. Compress all but the floor.
            compress = messages[:-_ALWAYS_VERBATIM_TURNS]
        if not compress:
            return False

        profile = (
            await db.execute(select(Profile).where(Profile.user_id == user_id))
        ).scalar_one_or_none()
        addressed_name = (profile.preferred_name if profile else None) or "They"

        version = await active_template(db, SUMMARY_PROMPT_NAME)
        system = render(
            version.template,
            addressed_name=addressed_name,
            previous_summary=thread.summary,
        )

    request = GenerationRequest(
        system=system,
        turns=[Turn(role="user", content=_transcript(compress, addressed_name))],
        model=settings.llm_model,
        max_output_tokens=settings.llm_summary_max_output_tokens,
        # Low temperature: this is compression, not composition.
        temperature=0.2,
    )

    try:
        result = await call_provider(settings, request)
    except AppError as exc:
        logger.warning("summarisation_failed", code=exc.code)
        return False

    if not result.text.strip():
        logger.warning("summarisation_empty")
        return False

    async with session_for_user(user_id) as db:
        saved = (
            await db.execute(
                update(Thread)
                .where(
                    Thread.id == thread_id,
                    Thread.user_id == user_id,
                    # Another pass may have finished while the model was writing this one.
                    Thread.summary_upto_seq == thread.summary_upto_seq,
                )
                .values(summary=result.text.strip(), summary_upto_seq=compress[-1].seq)
                .returning(Thread.id)
            )
        ).scalar_one_or_none()
    if saved is None:
        return False

    logger.info(
        "thread_summarised",
        compressed_turns=len(compress),
        upto_seq=compress[-1].seq,
        output_tokens=result.output_tokens,
    )
    return True
