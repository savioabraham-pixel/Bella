"""Feedback is stored, and somebody is told."""

from __future__ import annotations

import smtplib
from collections.abc import Iterator
from email.message import EmailMessage
from typing import Any, get_args

import pytest
from httpx import AsyncClient, Response
from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.config import Settings
from app.modules.feedback import service
from app.modules.feedback.schemas import FeedbackKind
from tests.test_auth import bearer
from tests.test_me import token_for

pytestmark = [pytest.mark.integration]

FEEDBACK_URL = "/v1/feedback"


class Mailbox:
    """Stands in for `smtplib.SMTP`, and keeps what happened in order."""

    def __init__(self) -> None:
        self.steps: list[str] = []
        self.mails: list[EmailMessage] = []
        self.broken = False

    def __call__(self, host: str, port: int, timeout: float) -> Mailbox:
        if self.broken:
            raise ConnectionRefusedError
        return self

    def __enter__(self) -> Mailbox:
        return self

    def __exit__(self, *_: object) -> None:
        self.steps.append("quit")

    def starttls(self, **_: Any) -> None:
        self.steps.append("tls")

    def login(self, username: str, password: str) -> None:
        self.steps.append(f"login {username}")

    def send_message(self, mail: EmailMessage) -> None:
        self.steps.append("send")
        self.mails.append(mail)


@pytest.fixture
def mailbox(monkeypatch: pytest.MonkeyPatch, settings: Settings) -> Iterator[Mailbox]:
    box = Mailbox()
    monkeypatch.setattr(smtplib, "SMTP", box)
    monkeypatch.setattr(settings, "smtp_host", "mail.example.test")
    monkeypatch.setattr(settings, "feedback_email", "owner@example.test")
    monkeypatch.setattr(settings, "smtp_username", None)
    yield box


async def give(client: AsyncClient, token: str, content: str, kind: str = "broken") -> Response:
    body = {"kind": kind, "content": content}
    return await client.post(FEEDBACK_URL, headers=bearer(token), json=body)


async def stored(conn: AsyncConnection) -> list[str]:
    return list((await conn.execute(text("SELECT content FROM feedback"))).scalars())


async def test_it_reaches_the_owner_with_what_is_needed_to_answer(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, mailbox: Mailbox
) -> None:
    token = await token_for(app_client, "fb_f1", email="asha@example.test", name="Asha")

    response = await give(app_client, token, "  বাংলা লেখা ছোট 🙂  ")

    assert response.status_code == 201
    reference = response.json()["reference"]
    assert await stored(admin_conn) == ["বাংলা লেখা ছোট 🙂"]
    row_id = (await admin_conn.execute(text("SELECT id FROM feedback"))).scalar_one()
    assert reference == f"FB-{row_id.hex[-8:].upper()}"

    [mail] = mailbox.mails
    assert mail["To"] == "owner@example.test"
    assert mail["Reply-To"] == "asha@example.test"
    assert mail["Subject"] == f"[Bella] Something is broken ({reference})"
    words = mail.get_content()
    assert "বাংলা লেখা ছোট 🙂" in words
    assert "Asha, BE-" in words


async def test_a_dead_mail_server_loses_nothing(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, mailbox: Mailbox
) -> None:
    token = await token_for(app_client, "fb_f2")
    mailbox.broken = True

    assert (await give(app_client, token, "Still here")).status_code == 201
    assert await stored(admin_conn) == ["Still here"]


def test_a_password_travels_over_tls_only(mailbox: Mailbox, settings: Settings) -> None:
    with_login = settings.model_copy(
        update={"smtp_username": "asha", "smtp_password": SecretStr("x")}
    )
    service.send_mail(with_login, "FB-1", EmailMessage())
    assert mailbox.steps == ["tls", "login asha", "send", "quit"]


def test_without_a_mail_server_nothing_is_attempted(mailbox: Mailbox, settings: Settings) -> None:
    service.send_mail(settings.model_copy(update={"smtp_host": ""}), "FB-1", EmailMessage())
    assert mailbox.steps == []


@pytest.mark.parametrize("kind", get_args(FeedbackKind))
async def test_the_database_takes_every_kind(
    app_client: AsyncClient, clean_db: None, mailbox: Mailbox, kind: str
) -> None:
    token = await token_for(app_client, "fb_f3")
    assert (await give(app_client, token, "Hello", kind)).status_code == 201


async def test_what_cannot_be_feedback_is_refused(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, mailbox: Mailbox
) -> None:
    token = await token_for(app_client, "fb_f4")

    assert (await give(app_client, token, "   ")).status_code == 422
    assert (await give(app_client, token, "x" * 5_001)).status_code == 422
    assert (await give(app_client, token, "Hello", "spam")).status_code == 422
    assert (await app_client.post(FEEDBACK_URL, json={})).status_code == 401
    assert await stored(admin_conn) == []
    assert mailbox.mails == []


async def test_nobody_can_fill_the_inbox(
    app_client: AsyncClient, clean_db: None, admin_conn: AsyncConnection, mailbox: Mailbox
) -> None:
    token = await token_for(app_client, "fb_f5", email="f5@example.test")
    for number in range(service.DAILY_LIMIT):
        assert (await give(app_client, token, str(number))).status_code == 201

    refused = await give(app_client, token, "One more")
    assert refused.status_code == 429
    assert refused.json()["error"]["code"] == "feedback_limit_reached"
    assert len(mailbox.mails) == service.DAILY_LIMIT

    # The limit is per person, and yesterday's do not count.
    other = await token_for(app_client, "fb_f6", email="f6@example.test")
    assert (await give(app_client, other, "Hello")).status_code == 201
    await admin_conn.execute(text("UPDATE feedback SET created_at = now() - interval '25 hours'"))
    await admin_conn.commit()
    assert (await give(app_client, token, "Next day")).status_code == 201
