"""`/feedback`: tell whoever runs Bella what is broken, missing or good."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, status

from app.core.deps import CurrentUser, ScopedSession, SettingsDep
from app.modules.feedback import service
from app.modules.feedback.schemas import FeedbackCreate, FeedbackResponse

router = APIRouter()


@router.post(
    "",
    response_model=FeedbackResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Send feedback about Bella",
)
async def send_feedback(
    body: FeedbackCreate,
    db: ScopedSession,
    principal: CurrentUser,
    settings: SettingsDep,
    after_response: BackgroundTasks,
) -> FeedbackResponse:
    reference, mail = await service.store_feedback(db, principal.user_id, body)
    after_response.add_task(service.send_mail, settings, reference, mail)
    return FeedbackResponse(reference=reference)
