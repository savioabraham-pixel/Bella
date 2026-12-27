"""Request and response bodies for `/feedback`."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

FeedbackKind = Literal["broken", "improve", "idea", "praise"]


class FeedbackCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: FeedbackKind
    content: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5_000)
    ]


class FeedbackResponse(BaseModel):
    reference: str
