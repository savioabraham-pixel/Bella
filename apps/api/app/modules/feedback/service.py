"""Feedback: stored first, then mailed to whoever runs Bella.

The old app once wrote it into a spreadsheet and told nobody.
"""

from __future__ import annotations

import datetime as dt
import smtplib
import ssl
import uuid
from email.message import EmailMessage

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import RateLimitedError
from app.core.logging import get_logger
from app.db.models.identity import Profile, User
from app.db.models.system import Feedback
from app.modules.feedback.schemas import FeedbackCreate

logger = get_logger(__name__)

# Each one is a mail in somebody's inbox.
DAILY_LIMIT = 10

_LABELS = {
    "broken": "Something is broken",
    "improve": "Make this better",
    "idea": "New idea",
    "praise": "I love this",
}


async def store_feedback(
    db: AsyncSession, user_id: uuid.UUID, body: FeedbackCreate
) -> tuple[str, EmailMessage]:
    """Returns the reference to quote, and the mail that is still to be sent."""
    since = dt.datetime.now(tz=dt.UTC) - dt.timedelta(days=1)
    sent = await db.execute(
        select(func.count())
        .select_from(Feedback)
        .where(Feedback.user_id == user_id, Feedback.created_at > since)
    )
    if sent.scalar_one() >= DAILY_LIMIT:
        raise RateLimitedError(
            "You have sent a lot of feedback today. Please send the rest tomorrow.",
            code="feedback_limit_reached",
        )

    feedback = Feedback(user_id=user_id, kind=body.kind, content=body.content)
    db.add(feedback)
    await db.flush()

    display_id, address, name = (
        await db.execute(
            select(User.display_id, User.email, Profile.preferred_name)
            .outerjoin(Profile, Profile.user_id == User.id)
            .where(User.id == user_id)
        )
    ).one()
    mail = EmailMessage()
    mail["Subject"] = f"[Bella] {_LABELS[body.kind]} ({feedback.reference})"
    if address:
        mail["Reply-To"] = address
    mail.set_content(f"{body.content}\n\n-- \n{name or 'No name'}, {display_id}\n{address or ''}\n")

    logger.info("feedback_stored", kind=body.kind, reference=feedback.reference)
    return feedback.reference, mail


def send_mail(settings: Settings, reference: str, mail: EmailMessage) -> None:
    """Blocking, so it runs after the response and outside the event loop.

    shortcut: a mail that fails is only logged, and the feedback stays in the table. Try again by
    itself once there is a background worker.
    """
    if not (settings.smtp_host and settings.feedback_email):
        logger.error("feedback_not_mailed", reference=reference, reason="mail is not configured")
        return

    mail["From"] = mail["To"] = settings.feedback_email
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
            if settings.smtp_username and settings.smtp_password:
                server.starttls(context=ssl.create_default_context())
                server.login(settings.smtp_username, settings.smtp_password.get_secret_value())
            server.send_message(mail)
    except (OSError, smtplib.SMTPException) as exc:
        logger.error("feedback_not_mailed", reference=reference, reason=type(exc).__name__)
        return
    logger.info("feedback_mailed", reference=reference)
