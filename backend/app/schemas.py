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


def decode_jpeg(data):
    """Strict base64 -> bytes of one JPEG, longest side <= 1280, PIL-verified.

    Shared by the API boundary (Photo) and the provider re-check, so both apply
    the identical format/size/integrity rules while each decodes only once.
    Raises ValueError on any defect.
    """
    try:
        if not isinstance(data, str) or len(data) > MAX_PHOTO_BASE64:
            raise ValueError()
        raw = base64.b64decode(data, validate=True)
        with Image.open(io.BytesIO(raw)) as image:
            if image.format != "JPEG" or max(image.size) > 1280:
                raise ValueError()
            image.verify()
    except Exception:
        raise ValueError("invalid JPEG or hash") from None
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
