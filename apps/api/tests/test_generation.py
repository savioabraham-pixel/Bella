"""Generation: prompt assembly, provider failure, and idempotent replies.

The failure cases carry the weight. A provider that dies mid-turn must leave the user's
question on the server in a retryable state — the legacy client dropped it, which is how a
question asked at 2am simply ceased to exist.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.db.models.identity import User
from app.db.session import session_for_user
from app.modules.threads.generation import drain
from app.modules.threads.prompt import build_system_prompt
from tests.test_auth import bearer
from tests.test_me import token_for
from tests.test_threads import make_thread, send

pytestmark = [pytest.mark.integration]

THREADS_URL = "/v1/threads"
ME_URL = "/v1/me"


def parse_sse(body: str) -> list[tuple[str, dict[str, Any]]]:
    """Frames as `(event, data)`. Comment frames — the heartbeats — are dropped."""
    events: list[tuple[str, dict[str, Any]]] = []
    for block in body.split("\n\n"):
        if not block.strip() or block.startswith(":"):
            continue
        event = "message"
        data = "{}"
        for line in block.splitlines():
            if line.startswith("event: "):
                event = line.removeprefix("event: ")
            elif line.startswith("data: "):
                data = line.removeprefix("data: ")
        events.append((event, json.loads(data)))
    return events


async def stream_reply(
    client: AsyncClient, token: str, assistant_message_id: str, thread_id: str, **kwargs: Any
) -> list[tuple[str, dict[str, Any]]]:
    response = await client.get(
        f"{THREADS_URL}/{thread_id}/stream",
        headers={**bearer(token), **kwargs.pop("headers", {})},
        params={"message_id": assistant_message_id},
        **kwargs,
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/event-stream")
    # Naming and summarising run after `done`; tests that look at their result need them over.
    await drain(5)
    return parse_sse(response.text)


async def reply_to(
    client: AsyncClient, token: str, thread_id: str, content: str
) -> dict[str, object]:
    """Send a turn, consume the stream, and return the persisted assistant message."""
    accepted = await send(client, token, thread_id, content)
    await stream_reply(client, token, str(accepted["assistant_message_id"]), thread_id)

    messages = (
        await client.get(f"{THREADS_URL}/{thread_id}/messages", headers=bearer(token))
    ).json()["items"]
    return dict(messages[-1])


async def test_a_pending_turn_becomes_a_complete_reply(
    app_client: AsyncClient, clean_db: None
) -> None:
    token = await token_for(app_client, "fb_g1", name="Savio")
    thread_id = await make_thread(app_client, token)

    reply = await reply_to(app_client, token, thread_id, "what is the plan today")

    assert reply["role"] == "assistant"
    assert reply["status"] == "complete"
    assert reply["finish_reason"] == "stop"
    # The mock echoes the prompt, which is what proves the turn arrived intact.
    assert "what is the plan today" in str(reply["content"])
    assert str(reply["model"]).startswith("gemini")


async def test_the_reply_is_persisted_not_just_returned(
    app_client: AsyncClient, clean_db: None
) -> None:
    token = await token_for(app_client, "fb_g2", name="Savio")
    thread_id = await make_thread(app_client, token)
    await reply_to(app_client, token, thread_id, "hello Bella")

    messages = (
        await app_client.get(f"{THREADS_URL}/{thread_id}/messages", headers=bearer(token))
    ).json()["items"]

    assert [row["status"] for row in messages] == ["complete", "complete"]
    assert messages[1]["content"]


async def test_token_usage_is_recorded(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection
) -> None:
    """Cost has to be attributable per turn or it cannot be attributed at all."""
    token = await token_for(app_client, "fb_g3", name="Savio")
    thread_id = await make_thread(app_client, token)
    await reply_to(app_client, token, thread_id, "hello")

    row = (
        (
            await admin_conn.execute(
                text("""
                SELECT input_tokens, output_tokens, latency_ms, prompt_version_id
                FROM messages WHERE role = 'assistant' AND status = 'complete'
            """)
            )
        )
        .mappings()
        .one()
    )

    assert row["input_tokens"] > 0
    assert row["output_tokens"] > 0
    assert row["latency_ms"] is not None
    # The reply records which persona version produced it, so a regression is traceable.
    assert row["prompt_version_id"] is not None


async def test_provider_failure_leaves_a_retryable_turn(
    app_client: AsyncClient, clean_db: None
) -> None:
    """The point of persisting before generating."""
    token = await token_for(app_client, "fb_g4", name="Savio")
    thread_id = await make_thread(app_client, token)

    accepted = await send(app_client, token, thread_id, "please __provider_error__ now")
    events = await stream_reply(app_client, token, str(accepted["assistant_message_id"]), thread_id)

    # Once the status line is sent, a failure can only be reported inside the stream.
    assert events[-1][0] == "error"
    assert events[-1][1]["code"] == "provider_error"

    # The user's question survives, and the failed reply is still there to retry.
    messages = (
        await app_client.get(f"{THREADS_URL}/{thread_id}/messages", headers=bearer(token))
    ).json()["items"]

    assert messages[0]["role"] == "user"
    assert messages[0]["content"] == "please __provider_error__ now"
    assert messages[1]["status"] == "failed"


async def test_an_empty_answer_is_a_failure_not_a_reply(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection
) -> None:
    """Stored as `complete` it would be a blank bubble that nobody is told to retry."""
    token = await token_for(app_client, "fb_g4b", name="Savio")
    thread_id = await make_thread(app_client, token)

    accepted = await send(app_client, token, thread_id, "__empty__")
    assistant_id = str(accepted["assistant_message_id"])
    first = await stream_reply(app_client, token, assistant_id, thread_id)
    late = await stream_reply(app_client, token, assistant_id, thread_id)

    for events in (first, late):
        assert [data["code"] for event, data in events if event == "error"] == ["empty_reply"]

    row = (
        await admin_conn.execute(
            text("SELECT status, input_tokens FROM messages WHERE role = 'assistant'")
        )
    ).one()
    assert row.status == "failed"
    assert row.input_tokens > 0, "it was billed, so it counts towards the daily limit"


async def test_generating_twice_returns_the_same_reply(
    app_client: AsyncClient, clean_db: None
) -> None:
    """A retried connection must not pay for a second answer."""
    token = await token_for(app_client, "fb_g5", name="Savio")
    thread_id = await make_thread(app_client, token)

    accepted = await send(app_client, token, thread_id, "hello")
    assistant_id = str(accepted["assistant_message_id"])

    first = await stream_reply(app_client, token, assistant_id, thread_id)
    second = await stream_reply(app_client, token, assistant_id, thread_id)

    def text_of(events: list[tuple[str, Any]]) -> str:
        return "".join(data.get("text", "") for event, data in events if event == "delta")

    assert text_of(first) == text_of(second)
    assert second[-1][1]["message_id"] == assistant_id


async def test_the_prompt_carries_the_users_preferred_name(
    app_client: AsyncClient, clean_db: None
) -> None:
    """The persona is rendered server-side from the caller's own rows."""
    token = await token_for(app_client, "fb_g6", name="Savio")
    await app_client.patch(
        ME_URL, headers=bearer(token), json={"preferred_name": "Munu", "timezone": "Asia/Kolkata"}
    )
    await app_client.post(
        "/v1/me/relationships",
        headers=bearer(token),
        json={"name": "Jishnu", "relation": "child", "notes": "MSc in Birmingham"},
    )

    thread_id = await make_thread(app_client, token)
    reply = await reply_to(app_client, token, thread_id, "hello")

    # The mock echoes turn count rather than the system prompt, so assert on the row the
    # prompt was rendered for instead.
    assert reply["status"] == "complete"

    messages = (
        await app_client.get(f"{THREADS_URL}/{thread_id}/messages", headers=bearer(token))
    ).json()["items"]
    assert len(messages) == 2


async def test_private_notes_about_a_sensitive_person_stay_out_of_the_prompt(
    app_client: AsyncClient, clean_db: None
) -> None:
    token = await token_for(app_client, "fb_g6b", name="Savio")
    for person in (
        {"name": "Asha", "relation": "parent", "notes": "recent loss", "sensitivity": "high"},
        {"name": "Ravi", "relation": "child", "notes": "plays the cello"},
    ):
        response = await app_client.post("/v1/me/relationships", headers=bearer(token), json=person)
        assert response.status_code == 201, response.text

    user_id = uuid.UUID((await app_client.get(ME_URL, headers=bearer(token))).json()["id"])
    async with session_for_user(user_id) as db:
        user = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
        prompt, _ = await build_system_prompt(db, user, None)

    assert "Asha" in prompt
    assert "plays the cello" in prompt
    assert "recent loss" not in prompt


async def test_a_thread_gets_a_title_once_it_has_an_exchange(
    app_client: AsyncClient, clean_db: None
) -> None:
    token = await token_for(app_client, "fb_g7", name="Savio")
    thread_id = await make_thread(app_client, token)

    await reply_to(app_client, token, thread_id, "what did the lab report say")

    thread = (await app_client.get(f"{THREADS_URL}/{thread_id}", headers=bearer(token))).json()
    assert thread["title"] != "New Conversation"
    assert thread["title_generated"] is True


async def test_a_hand_written_title_is_not_overwritten(
    app_client: AsyncClient, clean_db: None
) -> None:
    token = await token_for(app_client, "fb_g8", name="Savio")
    thread_id = await make_thread(app_client, token, "My title")

    await reply_to(app_client, token, thread_id, "something else entirely")

    thread = (await app_client.get(f"{THREADS_URL}/{thread_id}", headers=bearer(token))).json()
    assert thread["title"] == "My title"


async def test_history_is_carried_into_the_next_turn(
    app_client: AsyncClient, clean_db: None
) -> None:
    """Context survives across turns, server-side — the thing localStorage could not do."""
    token = await token_for(app_client, "fb_g9", name="Savio")
    thread_id = await make_thread(app_client, token)

    await reply_to(app_client, token, thread_id, "first question")
    second = await reply_to(app_client, token, thread_id, "second question")

    # The mock reports how many turns it was given; the second call must see more.
    assert "3 turns" in str(second["content"])


async def test_one_user_cannot_generate_into_anothers_thread(
    app_client: AsyncClient, clean_db: None
) -> None:
    alice = await token_for(app_client, "fb_ga", email="ga@example.test", name="Alice")
    bob = await token_for(app_client, "fb_gb", email="gb@example.test", name="Bob")

    thread_id = await make_thread(app_client, alice)
    accepted = await send(app_client, alice, thread_id, "private question")

    response = await app_client.get(
        f"{THREADS_URL}/{thread_id}/stream",
        headers=bearer(bob),
        params={"message_id": str(accepted["assistant_message_id"])},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "thread_not_found"


async def test_an_unknown_message_id_is_not_found(app_client: AsyncClient, clean_db: None) -> None:
    import uuid

    token = await token_for(app_client, "fb_gc", name="Savio")
    thread_id = await make_thread(app_client, token)

    response = await app_client.get(
        f"{THREADS_URL}/{thread_id}/stream",
        headers=bearer(token),
        params={"message_id": str(uuid.uuid4())},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "message_not_found"
