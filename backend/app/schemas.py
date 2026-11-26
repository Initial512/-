import base64
import hashlib
import io
from typing import Literal
from uuid import UUID
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


MAX_PHOTO_BASE64 = 6 * 1024 * 1024


def validate_jpeg(raw, max_edge, max_pixels):
    if not raw.startswith(b"\xff\xd8") or not raw.endswith(b"\xff\xd9"):
        raise ValueError("invalid JPEG")
    try:
        with Image.open(io.BytesIO(raw), formats=("JPEG",)) as image:
            width, height = image.size
            if (
                min(width, height) <= 0
                or max(width, height) > max_edge
                or width * height > max_pixels
            ):
                raise ValueError("invalid JPEG dimensions")
            image.load()
    except (OSError, Image.DecompressionBombError):
        raise ValueError("invalid JPEG") from None


def decode_jpeg(data):
    """Decode and validate JPEG data at both the API and provider boundaries."""
    if not isinstance(data, str) or len(data) > MAX_PHOTO_BASE64:
        raise ValueError("invalid JPEG")
    raw = base64.b64decode(data, validate=True)
    validate_jpeg(raw, 1280, 1280**2)
    return raw


class Photo(Strict):
    mime: Literal["image/jpeg"]
    base64: str = Field(max_length=MAX_PHOTO_BASE64)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")

    @model_validator(mode="after")
    def validate_image(self):
        raw = decode_jpeg(self.base64)
        # The client-supplied digest is verified here, never trusted.
        if hashlib.sha256(raw).hexdigest() != self.sha256:
            raise ValueError("invalid JPEG or hash")
        return self


class Common(Strict):
    operation_id: UUID
    contract_version: Literal["v1"] = "v1"
    consent_version: Literal["cost-notice-v1", "recipe-send-v2"]


class Recognition(Common):
    image: Photo
    user_description: str | None = Field(default=None, max_length=1000)
    intent: Literal["initial", "rerecognize", "correction", "append"] = "initial"


class Pick(Strict):
    id: str = Field(max_length=200)
    reason: str = Field(max_length=121)


class Answer(Strict):
    reply: str = Field(max_length=301)
    picks: list[Pick] = Field(max_length=3)


class Exchange(Strict):
    question: str = Field(min_length=1, max_length=300)
    answer: Answer


class Recipe(Common):
    catalog_version: str
    question: str = Field(min_length=1, max_length=300)
    history: list[Exchange] = Field(default_factory=list, max_length=6)


class Result(Strict):
    content: str
    model: str | None
    finish_reason: str | None
    usage: dict[str, int | None] | None


class Status(Strict):
    request_id: UUID
    state: Literal[
        "accepted",
        "queued",
        "dispatching",
        "succeeded",
        "failed",
        "cancelled",
        "delivery_uncertain",
    ]
    prompt_version: str
    delivery: Literal["not_sent", "sent", "uncertain"]
    result: Result | None
    acked: bool
    error_code: str | None = None


class ErrorDetail(Strict):
    code: str
    message: str
    retryable: bool = False
    delivery: Literal["not_sent", "sent", "uncertain"] = "not_sent"


class Error(Strict):
    error: ErrorDetail
    request_id: UUID
