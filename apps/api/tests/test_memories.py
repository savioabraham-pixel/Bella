"""What Bella remembers: what gets in, what stays out, and who can see and change it.

The model is scripted here. Whether a real one proposes the right things cannot be tested
without calling it; that the code refuses the wrong ones can.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.db.models.identity import Profile, User
from app.db.session import session_for_user
from app.modules.memories import remember
from app.modules.threads.prompt import build_system_prompt
from app.providers.base import GenerationRequest, GenerationResult
from tests.test_auth import bearer
from tests.test_generation import reply_to
from tests.test_me import token_for
from tests.test_threads import make_thread

pytestmark = [pytest.mark.integration]

MEMORIES_URL = "/v1/memories"

Script = Callable[..., list[GenerationRequest]]


def change(action: str, fact: str = "", **over: Any) -> dict[str, Any]:
    return {"action": action, "number": 0, "fact": fact, "asked": False, "private": False} | over


@pytest.fixture
def model_says(monkeypatch: pytest.MonkeyPatch) -> Script:
    """Decide what the model proposes. Returns the requests it is sent."""

    def script(
        *changes: dict[str, Any],
        raw: str | None = None,
        meanwhile: Callable[[], Awaitable[object]] | None = None,
    ) -> list[GenerationRequest]:
        requests: list[GenerationRequest] = []

        async def answer(_settings: object, request: GenerationRequest) -> GenerationResult:
            requests.append(request)
            if meanwhile:
                await meanwhile()
            reply = json.dumps({"changes": changes}) if raw is None else raw
            return GenerationResult(text=reply, model="m", provider="scripted")

        monkeypatch.setattr(remember, "call_provider", answer)
        return requests

    return script


async def remembered(client: AsyncClient, token: str) -> list[tuple[str, str]]:
    body = (await client.get(MEMORIES_URL, headers=bearer(token))).json()
    return [(item["content"], item["sensitivity"]) for item in body["items"]]


async def tell(client: AsyncClient, token: str, message: str) -> str:
    """Say something in a conversation of its own. Returns that conversation."""
    thread_id = await make_thread(client, token)
    reply = await reply_to(client, token, thread_id, message)
    assert reply["status"] == "complete"
    return thread_id


async def switch(client: AsyncClient, token: str, *, on: bool) -> None:
    body = {"kind": "memory_storage", "version": "1", "granted": on}
    response = await client.post("/v1/me/consents", headers=bearer(token), json=body)
    assert response.status_code == 201


async def prompt_for(admin_conn: AsyncConnection) -> str:
    user_id = (await admin_conn.execute(text("SELECT id FROM users"))).scalar_one()
    async with session_for_user(user_id) as db:
        user = (await db.execute(select(User))).scalar_one()
        return (await build_system_prompt(db, user, None))[0]


# ── remembering ───────────────────────────────────────────────────────────────
async def test_what_is_remembered_is_known_in_the_next_conversation(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection
) -> None:
    """With the test model, from the message to the next prompt."""
    token = await token_for(app_client, "fb_mem1", name="Asha")

    await tell(app_client, token, "Remember that I take my tea without sugar")

    assert await remembered(app_client, token) == [("I take my tea without sugar", "normal")]
    assert "- I take my tea without sugar" in await prompt_for(admin_conn)


async def test_the_model_sees_the_message_in_context_and_what_is_stored(
    app_client: AsyncClient, clean_db: None, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem2", name="Asha")
    model_says(change("add", "Has a cat called Miso."))
    thread_id = await tell(app_client, token, "My cat Miso says hello")

    requests = model_says()
    await reply_to(app_client, token, thread_id, "yes, please do")

    assert "1. Has a cat called Miso." in requests[0].system
    conversation = requests[0].turns[0].content
    assert conversation.startswith("EARLIER\n\nAsha: My cat Miso says hello\n\nBella: ")
    assert conversation.endswith("LATEST MESSAGE\nyes, please do")


async def test_a_fact_is_corrected_and_forgotten(
    app_client: AsyncClient, clean_db: None, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem3")
    model_says(change("add", "Lives in Pune."))
    await tell(app_client, token, "I live in Pune")
    model_says(change("add", "Has a cat."))
    await tell(app_client, token, "I have a cat")

    model_says(change("replace", "Lives in Nagpur.", number=1))
    await tell(app_client, token, "I have moved to Nagpur")
    assert await remembered(app_client, token) == [
        ("Has a cat.", "normal"),
        ("Lives in Nagpur.", "normal"),
    ]

    model_says(change("forget", number=1, asked=True), change("forget", number=2, asked=True))
    await tell(app_client, token, "Forget both of those")
    assert await remembered(app_client, token) == []


async def test_the_same_fact_is_stored_once(
    app_client: AsyncClient, clean_db: None, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem4")
    model_says(change("add", "Has a cat."), change("add", "has  a cat."))

    await tell(app_client, token, "I have a cat")
    await tell(app_client, token, "I have a cat")

    assert await remembered(app_client, token) == [("Has a cat.", "normal")]


async def test_every_part_of_the_prompt_has_a_line_of_its_own(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection
) -> None:
    """The template drops line breaks after its tags, which once glued a name to the next line."""
    token = await token_for(app_client, "fb_mem15", name="Asha")
    for name in ("Ravi", "Meera"):
        body = {"name": name, "relation": "sibling", "notes": f"{name} paints"}
        await app_client.post("/v1/me/relationships", headers=bearer(token), json=body)
    await tell(app_client, token, "Remember I like tea")

    user_id = (await admin_conn.execute(text("SELECT id FROM users"))).scalar_one()
    async with session_for_user(user_id) as db:
        user = (await db.execute(select(User))).scalar_one()
        profile = (await db.execute(select(Profile))).scalar_one()
        profile.group_name, profile.bio = "Friends", "A gardener"
        profile.pronouns, profile.pronunciation = "she/her", "AH-sha"
        prompt, _ = await build_system_prompt(db, user, profile, conversation_summary="A trip.")

    lines = prompt.splitlines()
    for line in (
        "CURRENT USER: Asha",
        "GROUP: Friends",
        "USER BACKGROUND: A gardener",
        "PRONOUNS: she/her",
        "- Ravi (sibling) — Ravi paints",
        "- Meera (sibling) — Meera paints",
        "WHAT YOU REMEMBER ABOUT ASHA",
        "- I like tea",
        "HOW YOUR MEMORY WORKS",
        "A trip.",
        "PERSONALITY & TONE (STRICT)",
    ):
        assert line in lines, line
    for start in ("PREFERRED ADDRESS NAME:", "NAME PRONUNCIATION: AH-sha", "LOCAL TIME:"):
        assert any(line.startswith(start) for line in lines), start


# ── rules the model cannot break ──────────────────────────────────────────────
async def test_a_private_fact_is_stored_only_when_asked(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem5")

    model_says(change("add", "Has asthma.", private=True))
    await tell(app_client, token, "My asthma is bad today")
    assert await remembered(app_client, token) == []

    model_says(change("add", "Has asthma.", private=True, asked=True))
    await tell(app_client, token, "Remember that I have asthma")
    assert await remembered(app_client, token) == [("Has asthma.", "high")]

    # Kept up to date without asking again, and still private when the model forgets to say so.
    model_says(change("replace", "Has mild asthma.", number=1))
    await tell(app_client, token, "It is only mild asthma now")
    assert await remembered(app_client, token) == [("Has mild asthma.", "high")]

    prompt = await prompt_for(admin_conn)
    assert prompt.index("Never raise these yourself") < prompt.index("- Has mild asthma.")


async def test_nothing_is_forgotten_unasked_or_outside_the_list(
    app_client: AsyncClient, clean_db: None, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem6")
    model_says(change("add", "Has a cat."))
    await tell(app_client, token, "I have a cat")

    model_says(
        change("forget", number=1),
        change("forget", number=0, asked=True),
        change("forget", number=2, asked=True),
        change("replace", "Has a dog.", number=-1),
        change("add", "x" * 201),
        change("add", "  "),
    )
    await tell(app_client, token, "What a day")

    assert await remembered(app_client, token) == [("Has a cat.", "normal")]


async def test_an_unreadable_answer_costs_nobody_their_reply(
    app_client: AsyncClient, clean_db: None, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem7")
    model_says(raw='{"changes": [{"action": "add", "fact": "cut off')

    await tell(app_client, token, "I have a cat")

    assert await remembered(app_client, token) == []


async def test_nothing_is_kept_from_a_conversation_deleted_meanwhile(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem8")

    async def delete_threads() -> None:
        await admin_conn.execute(text("DELETE FROM threads"))
        await admin_conn.commit()

    model_says(change("add", "Has a cat."), meanwhile=delete_threads)
    thread_id = await make_thread(app_client, token)
    with pytest.raises(KeyError):  # there is no conversation left to read the reply from
        await reply_to(app_client, token, thread_id, "I have a cat")

    assert await remembered(app_client, token) == []


async def test_a_full_memory_takes_nothing_new(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem9")
    await admin_conn.execute(text("UPDATE user_quotas SET memories_limit = 1"))
    await admin_conn.commit()

    model_says(change("add", "Has a cat."), change("add", "Has a dog."))
    await tell(app_client, token, "I have a cat and a dog")

    assert await remembered(app_client, token) == [("Has a cat.", "normal")]
    assert "Your memory is full" in await prompt_for(admin_conn)


async def test_switched_off_means_the_model_is_not_even_asked(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, model_says: Script
) -> None:
    token = await token_for(app_client, "fb_mem10")
    model_says(change("add", "Has a cat."))
    await tell(app_client, token, "I have a cat")

    await switch(app_client, token, on=False)
    requests = model_says(change("add", "Has a dog."))
    await tell(app_client, token, "I have a dog")

    assert requests == []
    body = (await app_client.get(MEMORIES_URL, headers=bearer(token))).json()
    assert (body["paused"], len(body["items"])) == (True, 1)
    assert "has switched remembering off" in await prompt_for(admin_conn)

    await switch(app_client, token, on=True)
    await tell(app_client, token, "I have a dog")
    assert len(await remembered(app_client, token)) == 2


# ── my memory ─────────────────────────────────────────────────────────────────
async def test_somebody_can_correct_and_delete_their_own(
    app_client: AsyncClient, clean_db: None
) -> None:
    token = await token_for(app_client, "fb_mem11")
    await tell(app_client, token, "Remember I like tea")
    listed = (await app_client.get(MEMORIES_URL, headers=bearer(token))).json()
    assert listed["limit"] == 100
    url = f"{MEMORIES_URL}/{listed['items'][0]['id']}"

    for wrong in ("", "  \n ", "x" * 201, None):
        response = await app_client.patch(url, headers=bearer(token), json={"content": wrong})
        assert response.status_code == 422, wrong

    await app_client.patch(url, headers=bearer(token), json={"content": " I like\ncoffee "})
    assert await remembered(app_client, token) == [("I like coffee", "normal")]

    assert (await app_client.delete(url, headers=bearer(token))).status_code == 204
    assert (await app_client.delete(url, headers=bearer(token))).status_code == 404
    assert await remembered(app_client, token) == []


@pytest.mark.security
async def test_nobody_else_can_see_or_change_it(app_client: AsyncClient, clean_db: None) -> None:
    asha = await token_for(app_client, "fb_mem12", email="asha@example.test")
    ravi = await token_for(app_client, "fb_mem13", email="ravi@example.test")
    await tell(app_client, asha, "Remember I like tea")
    listed = (await app_client.get(MEMORIES_URL, headers=bearer(asha))).json()
    url = f"{MEMORIES_URL}/{listed['items'][0]['id']}"

    assert await remembered(app_client, ravi) == []
    patch = {"content": "I like nothing"}
    assert (await app_client.patch(url, headers=bearer(ravi), json=patch)).status_code == 404
    assert (await app_client.delete(url, headers=bearer(ravi))).status_code == 404
    assert (await app_client.get(MEMORIES_URL)).status_code == 401
    assert await remembered(app_client, asha) == [("I like tea", "normal")]


async def test_an_unknown_memory_is_not_found(app_client: AsyncClient, clean_db: None) -> None:
    token = await token_for(app_client, "fb_mem14")
    url = f"{MEMORIES_URL}/{uuid.uuid4()}"
    assert (await app_client.delete(url, headers=bearer(token))).status_code == 404
