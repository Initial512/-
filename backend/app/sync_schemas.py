import json
from typing import Literal
from uuid import UUID
from pydantic import Field, model_validator
from app.schemas import Strict

ENTITY_TYPES = Literal["profile", "nutrition_plan", "meal", "weight_entry"]
ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$"
MAX_PAYLOAD_BYTES = 64 * 1024
HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION = "health-privacy-2026-11-27.2"


def validate_payload(value):
    pending = [(value, 0)]
    while pending:
        node, depth = pending.pop()
        if depth > 32:
            raise ValueError("sync payload too deeply nested")
        if isinstance(node, dict):
            for key, child in node.items():
                normalized = key.lower().replace("-", "_")
                if (
                    normalized
                    in {
                        "base64",
                        "bytes",
                        "file_bytes",
                        "photo_bytes",
                        "image_bytes",
                        "relative_path",
                        "file_uri",
                        "photo_uri",
                        "local_path",
                        "raw_response",
                        "raw_ai_response",
                        "result_json",
                    }
                    or normalized.endswith("_base64")
                    or normalized.endswith("_bytes")
                ):
                    raise ValueError("photo files cannot be synchronized")
                pending.append((child, depth + 1))
        elif isinstance(node, list):
            for child in node:
                pending.append((child, depth + 1))
        elif isinstance(node, str) and (
            "\x00" in node or node.startswith("data:image/")
        ):
            raise ValueError("invalid sync payload string")

    try:
        size = len(
            json.dumps(
                value,
                ensure_ascii=False,
                sort_keys=True,
                separators=(",", ":"),
                allow_nan=False,
            ).encode()
        )
    except (TypeError, ValueError):
        raise ValueError("invalid sync payload") from None
    if size > MAX_PAYLOAD_BYTES:
        raise ValueError("sync payload too large")
    return value


class SyncConsent(Strict):
    device_id: str = Field(min_length=1, max_length=100, pattern=ID_PATTERN)
    privacy_version: str = Field(min_length=1, max_length=40, pattern=r"^[^\x00]+$")


class SyncConsentStatus(Strict):
    enabled: bool
    can_revoke: bool
    photo_receipt: UUID | None


class SyncConsentRevoked(Strict):
    enabled: Literal[False]


class SyncBootstrap(Strict):
    device_id: str = Field(min_length=1, max_length=100, pattern=ID_PATTERN)
    snapshot_id: UUID | None = None
    generation: int | None = Field(default=None, strict=True, ge=1, le=2_147_483_647)
    offset: int = Field(default=0, strict=True, ge=0, le=2_147_483_647)
    limit: int = Field(default=100, strict=True, ge=1, le=200)


class SyncOperation(Strict):
    operation_id: UUID
    entity_type: ENTITY_TYPES
    entity_id: str = Field(min_length=1, max_length=128, pattern=ID_PATTERN)
    base_revision: int = Field(strict=True, ge=0, le=2_147_483_647)
    schema_version: int = Field(strict=True, ge=1, le=1000)
    deleted: bool = Field(strict=True)
    payload: dict

    @model_validator(mode="after")
    def valid_payload(self):
        self.payload = validate_payload(self.payload)
        return self


class SyncPush(Strict):
    device_id: str = Field(min_length=1, max_length=100, pattern=ID_PATTERN)
    batch_id: UUID
    generation: int = Field(strict=True, ge=1, le=2_147_483_647)
    operations: list[SyncOperation] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def unique_operations(self):
        if len({op.operation_id for op in self.operations}) != len(self.operations):
            raise ValueError("duplicate operation id")
        return self


class SyncPull(Strict):
    device_id: str = Field(min_length=1, max_length=100, pattern=ID_PATTERN)
    cursor: int = Field(strict=True, ge=0, le=9_223_372_036_854_775_807)
    limit: int = Field(strict=True, ge=1, le=500)
    generation: int = Field(strict=True, ge=1, le=2_147_483_647)


class SyncReset(Strict):
    device_id: str = Field(min_length=1, max_length=100, pattern=ID_PATTERN)
    operation_id: UUID
    generation: int = Field(strict=True, ge=1, le=2_147_483_647)
