"""Taking a copy of everything, and having everything erased."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.config import Settings
from app.db.models import RLS_TABLES, Base
from app.modules.threads.generation import drain, ensure_generation_started
from tests.test_auth import (
    REFRESH_URL,
    SESSION_URL,
    bearer,
    cookie_header,
    make_id_token,
    refresh_cookie,
    sign_in,
)
from tests.test_me import CONSENTS_URL, ME_URL, RELATIONSHIPS_URL
from tests.test_threads import make_thread, send

pytestmark = [pytest.mark.integration, pytest.mark.security]

EXPORT_URL = "/v1/me/export"


async def person_with_a_life(client: AsyncClient, uid: str, secret: str) -> dict[str, Any]:
    """Somebody with something in every table that the app can write to today."""
    signed_in = await sign_in(client, uid, email=f"{uid}@example.test", name="Asha")
    session = signed_in.json()
    token = session["access_token"]
    thread_id = await make_thread(client, token)
    accepted = await send(client, token, thread_id, secret)
    for url, body in (
        (RELATIONSHIPS_URL, {"name": secret, "relation": "friend"}),
        (CONSENTS_URL, {"kind": "privacy", "version": "1", "granted": True}),
    ):
        assert (await client.post(url, headers=bearer(token), json=body)).status_code == 201
    return {
        "id": uuid.UUID(session["user"]["id"]),
        "token": token,
        "response": signed_in,
        "thread_id": uuid.UUID(thread_id),
        "reply_id": uuid.UUID(accepted["assistant_message_id"]),
    }


async def rows_of(conn: AsyncConnection, user_id: uuid.UUID) -> dict[str, int]:
    counts = {}
    for table in RLS_TABLES:
        query = text(f"SELECT count(*) FROM {table} WHERE user_id = :id")  # noqa: S608
        counts[table] = (await conn.execute(query, {"id": user_id})).scalar_one()
    return {table: count for table, count in counts.items() if count}


@pytest.mark.parametrize(("method", "url"), [("DELETE", ME_URL), ("GET", EXPORT_URL)])
async def test_both_need_a_session(app_client: AsyncClient, method: str, url: str) -> None:
    assert (await app_client.request(method, url)).status_code == 401


# ── a copy ────────────────────────────────────────────────────────────────────
async def test_the_copy_holds_all_of_mine_and_nothing_of_yours(
    app_client: AsyncClient, clean_db: None
) -> None:
    asha = await person_with_a_life(app_client, "fb_asha", "asha-secret")
    await person_with_a_life(app_client, "fb_ravi", "ravi-secret")

    response = await app_client.get(EXPORT_URL, headers=bearer(asha["token"]))

    assert response.status_code == 200
    assert "ravi" not in response.text
    data = response.json()
    assert set(data) == {"users", "audit_log", *RLS_TABLES}
    assert data["users"][0]["email"] == "fb_asha@example.test"
    assert data["profiles"][0]["preferred_name"] == "Asha"
    assert data["relationships"][0]["name"] == "asha-secret"
    assert {row["content"] for row in data["messages"]} == {"asha-secret", ""}
    assert "refresh_token_hash" not in data["sessions"][0]


# ── erasure ───────────────────────────────────────────────────────────────────
async def test_deleting_an_account_leaves_nothing_behind(
    app_client: AsyncClient, admin_conn: AsyncConnection, clean_db: None, settings: Settings
) -> None:
    asha = await person_with_a_life(app_client, "fb_asha", "asha-secret")
    ravi = await person_with_a_life(app_client, "fb_ravi", "ravi-secret")
    ravis_rows = await rows_of(admin_conn, ravi["id"])
    assert await rows_of(admin_conn, asha["id"]) == ravis_rows

    response = await app_client.delete(ME_URL, headers=bearer(asha["token"]))

    assert response.status_code == 204
    assert settings.refresh_cookie_name in response.headers["set-cookie"]
    assert await rows_of(admin_conn, asha["id"]) == {}
    assert await rows_of(admin_conn, ravi["id"]) == ravis_rows

    # Neither the access token nor the refresh cookie opens anything any more.
    assert (await app_client.get(ME_URL, headers=bearer(asha["token"]))).status_code == 401
    cookie = cookie_header(settings, refresh_cookie(asha["response"], settings))
    assert (await app_client.post(REFRESH_URL, headers=cookie)).status_code == 401

    # The next sign-in is that of a stranger.
    body = {"id_token": make_id_token("fb_asha"), "create": False}
    assert (await app_client.post(SESSION_URL, json=body)).status_code == 404

    actions = await admin_conn.execute(
        text("SELECT action FROM audit_log WHERE target_user_id = :id"), {"id": asha["id"]}
    )
    assert "auth.user.deleted" in actions.scalars().all()


async def test_a_reply_still_being_written_does_not_bring_anything_back(
    app_client: AsyncClient, admin_conn: AsyncConnection, clean_db: None, settings: Settings
) -> None:
    asha = await person_with_a_life(app_client, "fb_asha", "asha-secret")
    await app_client.delete(ME_URL, headers=bearer(asha["token"]))

    await ensure_generation_started(
        settings, user_id=asha["id"], thread_id=asha["thread_id"], message_id=asha["reply_id"]
    )
    await drain(5)

    assert await rows_of(admin_conn, asha["id"]) == {}


@pytest.mark.parametrize("name", RLS_TABLES)
def test_every_table_goes_with_its_owner(name: str) -> None:
    """The erasure relies on this, for tables that nothing writes to yet as well."""
    (key,) = Base.metadata.tables[name].c.user_id.foreign_keys
    assert (key.target_fullname, key.ondelete) == ("users.id", "CASCADE")
