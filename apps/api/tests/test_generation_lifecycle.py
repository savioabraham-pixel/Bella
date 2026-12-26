"""What happens around a reply rather than in it: crashes, Stop, shutdown, locks and limits.

The mock provider answers instantly, which hides everything that can go wrong while a real
model takes its time. These replace it with one that waits until the test lets go.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from app.core.config import Settings
from app.db.session import get_engine
from app.modules.threads import generation
from app.modules.threads.prompt import PromptUnavailableError
from app.providers.base import Delta
from tests.test_auth import bearer
from tests.test_generation import reply_to, stream_reply
from tests.test_me import QUOTAS_URL, token_for
from tests.test_threads import THREADS_URL, make_thread, send

pytestmark = [pytest.mark.integration]


@dataclass
class SlowModel:
    """Says one word, then waits for `finish`."""

    started: asyncio.Event = field(default_factory=asyncio.Event)
    finish: asyncio.Event = field(default_factory=asyncio.Event)

    async def stream(self, *_: object) -> AsyncIterator[Delta]:
        yield Delta(text="one ")
        self.started.set()
        await self.finish.wait()
        yield Delta(text="two ", input_tokens=10, output_tokens=2)
        yield Delta(text="three ", finish_reason="stop")


@pytest.fixture
def slow_model(monkeypatch: pytest.MonkeyPatch) -> SlowModel:
    model = SlowModel()
    monkeypatch.setattr(generation, "provider_stream", model.stream)
    return model


async def reply_row(admin_conn: AsyncConnection, message_id: object) -> dict[str, Any]:
    row = await admin_conn.execute(
        text("SELECT status, content, error FROM messages WHERE id = :id"), {"id": message_id}
    )
    result = dict(row.mappings().one())
    await admin_conn.rollback()  # so that the next read sees what was committed since
    return result


# ── failure ───────────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    ("broken", "error", "code"),
    [
        ("provider_stream", RuntimeError("boom"), "internal_error"),
        ("build_system_prompt", PromptUnavailableError(), "prompt_unavailable"),
    ],
)
async def test_any_failure_leaves_a_reply_that_can_be_retried(
    broken: str,
    error: Exception,
    code: str,
    app_client: AsyncClient,
    clean_db: None,
    admin_conn: AsyncConnection,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Only the provider's own errors used to be recorded; the rest left a spinner for good."""

    def fail(*_: object, **__: object) -> None:
        raise error

    token = await token_for(app_client, "fb_l1", name="Savio")
    thread_id = await make_thread(app_client, token)
    accepted = await send(app_client, token, thread_id, "hello")
    message_id = str(accepted["assistant_message_id"])

    with monkeypatch.context() as patch:
        patch.setattr(generation, broken, fail)
        events = await stream_reply(app_client, token, message_id, thread_id)

    assert events[-1][0] == "error"
    assert events[-1][1]["code"] == code
    assert (await reply_row(admin_conn, message_id))["status"] == "failed"

    retried = await app_client.post(
        f"{THREADS_URL}/{thread_id}/messages/{message_id}/regenerate", headers=bearer(token)
    )
    assert retried.status_code == 202


async def test_a_reply_abandoned_by_a_dead_process_restarts_when_reopened(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection
) -> None:
    token = await token_for(app_client, "fb_l2", name="Savio")
    thread_id = await make_thread(app_client, token)
    accepted = await send(app_client, token, thread_id, "hello")
    message_id = str(accepted["assistant_message_id"])
    await admin_conn.execute(
        text("UPDATE messages SET status = 'streaming' WHERE id = :id"), {"id": message_id}
    )
    await admin_conn.commit()

    events = await stream_reply(app_client, token, message_id, thread_id)

    assert events[-1][0] == "done"
    assert (await reply_row(admin_conn, message_id))["status"] == "complete"


async def test_shutdown_fails_a_reply_that_cannot_finish_in_time(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, slow_model: SlowModel
) -> None:
    token = await token_for(app_client, "fb_l3", name="Savio")
    thread_id = await make_thread(app_client, token)
    accepted = await send(app_client, token, thread_id, "hello")
    message_id = str(accepted["assistant_message_id"])
    reader = asyncio.create_task(stream_reply(app_client, token, message_id, thread_id))
    await slow_model.started.wait()

    await generation.drain(0.01)

    row = await reply_row(admin_conn, message_id)
    assert row["status"] == "failed"
    assert row["error"]["code"] == "generation_interrupted"
    assert (await reader)[-1][0] == "error"


# ── while the model is writing ────────────────────────────────────────────────
async def test_nothing_is_held_while_the_model_writes(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, slow_model: SlowModel
) -> None:
    """One transaction used to span the model call, locking the thread and two connections."""
    token = await token_for(app_client, "fb_l4", name="Savio")
    thread_id = await make_thread(app_client, token)
    accepted = await send(app_client, token, thread_id, "hello")
    message_id = str(accepted["assistant_message_id"])
    reader = asyncio.create_task(stream_reply(app_client, token, message_id, thread_id))
    await slow_model.started.wait()

    assert (await reply_row(admin_conn, message_id))["status"] == "streaming"
    assert get_engine().pool.checkedout() == 0  # type: ignore[attr-defined]

    async with asyncio.timeout(3):
        renamed = await app_client.patch(
            f"{THREADS_URL}/{thread_id}", headers=bearer(token), json={"title": "Renamed"}
        )
        assert renamed.status_code == 200
        await send(app_client, token, thread_id, "a second question")

    slow_model.finish.set()
    assert (await reader)[-1][0] == "done"
    assert (await reply_row(admin_conn, message_id))["content"] == "one two three "


async def test_stop_works_at_once_and_keeps_the_words_so_far(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, slow_model: SlowModel
) -> None:
    """A reply of three deltas could not be stopped when only every eighth one was checked."""
    token = await token_for(app_client, "fb_l5", name="Savio")
    thread_id = await make_thread(app_client, token)
    accepted = await send(app_client, token, thread_id, "hello")
    message_id = str(accepted["assistant_message_id"])
    reader = asyncio.create_task(stream_reply(app_client, token, message_id, thread_id))
    await slow_model.started.wait()

    async with asyncio.timeout(3):
        stopped = await app_client.post(
            f"{THREADS_URL}/{thread_id}/messages/{message_id}/cancel", headers=bearer(token)
        )
    assert stopped.json()["status"] == "cancelled"

    slow_model.finish.set()
    events = await reader
    assert events[-1][0] == "done"
    assert events[-1][1]["finish_reason"] == "cancelled"

    row = await reply_row(admin_conn, message_id)
    assert row["status"] == "cancelled"
    assert row["content"] == "one two "


# ── durability ────────────────────────────────────────────────────────────────
async def test_a_turn_that_could_not_be_saved_is_not_reported_as_saved(
    app_client: AsyncClient, clean_db: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The commit has to come before the response, or its failure has nobody left to tell."""

    async def connection_lost(_session: AsyncSession) -> None:
        raise OperationalError("COMMIT", {}, Exception("connection lost"))

    token = await token_for(app_client, "fb_l6", name="Savio")
    thread_id = await make_thread(app_client, token)
    with monkeypatch.context() as patch:
        patch.setattr(AsyncSession, "commit", connection_lost)
        response = await app_client.post(
            f"{THREADS_URL}/{thread_id}/messages", headers=bearer(token), json={"content": "hello"}
        )
    assert response.status_code == 503


# ── spending ──────────────────────────────────────────────────────────────────
async def test_the_daily_token_limit_is_enforced(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection
) -> None:
    token = await token_for(app_client, "fb_l7", name="Savio")
    thread_id = await make_thread(app_client, token)
    await reply_to(app_client, token, thread_id, "hello")

    used = (await app_client.get(QUOTAS_URL, headers=bearer(token))).json()["tokens_today"]["used"]
    assert used > 0

    await admin_conn.execute(
        text("UPDATE user_quotas SET tokens_limit_daily = :used"), {"used": used}
    )
    await admin_conn.commit()

    accepted = await send(app_client, token, thread_id, "one more")
    refused = str(accepted["assistant_message_id"])
    events = await stream_reply(app_client, token, refused, thread_id)
    assert events == [
        (
            "error",
            {
                "code": "token_quota_exceeded",
                "message": "You have reached today's limit. Please try again later.",
            },
        )
    ]

    # Yesterday's usage no longer counts.
    await admin_conn.execute(text("UPDATE messages SET created_at = now() - interval '25 hours'"))
    await admin_conn.commit()
    assert (await reply_to(app_client, token, thread_id, "tomorrow"))["status"] == "complete"


async def test_replies_in_progress_count_towards_the_limit(
    app_client: AsyncClient,
    clean_db: None,
    admin_conn: AsyncConnection,
    settings: Settings,
    slow_model: SlowModel,
) -> None:
    """Otherwise a script opening many at once finds the meter at zero every time."""
    token = await token_for(app_client, "fb_l8", name="Savio")
    await admin_conn.execute(
        text("UPDATE user_quotas SET tokens_limit_daily = :limit"),
        {"limit": settings.llm_context_budget_tokens + settings.llm_max_output_tokens},
    )
    await admin_conn.commit()

    async def ask() -> str:
        thread_id = await make_thread(app_client, token)
        accepted = await send(app_client, token, thread_id, "hello")
        response = await app_client.get(
            f"{THREADS_URL}/{thread_id}/stream",
            headers=bearer(token),
            params={"message_id": str(accepted["assistant_message_id"])},
        )
        return response.text

    # The limit has room for exactly one, so the other three must be refused while it runs.
    replies = asyncio.as_completed([asyncio.create_task(ask()) for _ in range(4)])
    async with asyncio.timeout(5):
        refused = [await next(replies) for _ in range(3)]
    assert all("token_quota_exceeded" in reply for reply in refused)

    slow_model.finish.set()
    assert "event: done" in await next(replies)
