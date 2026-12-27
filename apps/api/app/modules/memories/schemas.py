"""Request and response bodies for `/memories`."""

from __future__ import annotations

import datetime as dt
import uuid
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

FACT_LENGTH = 200


def one_line(text: str) -> str:
    """Each memory is one line of the prompt."""
    return " ".join(text.split())


class MemoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    content: str
    sensitivity: str
    created_at: dt.datetime


class MemoryListResponse(BaseModel):
    items: list[MemoryResponse]
    limit: int
    paused: bool


class MemoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1),
        AfterValidator(one_line),
        Field(max_length=FACT_LENGTH),
    ]
