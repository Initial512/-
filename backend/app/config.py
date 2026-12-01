from typing import Literal
from pydantic import SecretStr, model_validator, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(hide_input_in_errors=True)
    environment: Literal["development", "test", "production"] = "development"
    service_role: Literal["api", "worker", "maintenance"] = "api"
    provider: Literal["mock", "deepseek"] = "mock"
    allow_real_ai: bool = False
    deepseek_key_file: str | None = None
    # Reviewed continuous-enablement policy (owner-only file, not in DB backups).
    real_ai_policy_file: str | None = None
    real_ai_unknown_stop_threshold: int = Field(default=3, ge=1, le=20)
    real_ai_unknown_window_seconds: int = Field(default=3600, ge=60, le=86400)
    database_url: str = "postgresql+psycopg://qingshi:local@localhost/qingshi"
    mock_access_token: SecretStr | None = None
    auth_mode: Literal["account", "legacy_mock"] = "account"
    mock_mail_capture: bool = False
    mock_recognition_fixture_file: str | None = None
    mock_auto_allowance: bool = False
    auth_pepper: SecretStr | None = None
    access_ttl_seconds: int = Field(default=600, ge=60, le=900)
    max_body_bytes: int = Field(default=7 * 1024 * 1024, ge=1024, le=7 * 1024 * 1024)
    # Entry admission counts live in each API process: N processes admit N times
    # as much. The peer is the ASGI client after Uvicorn's trusted-proxy rewrite.
    peer_body_concurrency: int = Field(default=32, ge=1, le=64)
    preauth_concurrency: int = Field(default=32, ge=1, le=32)
    # Per API process. Together at most the 40 Starlette request threads.
    db_pool_size: int = Field(default=10, ge=1, le=20)
    db_max_overflow: int = Field(default=10, ge=0, le=20)
    photo_upload_concurrency: int = Field(default=4, ge=1, le=16)
    request_body_timeout_seconds: float = Field(default=20, gt=0, le=60)
    photo_user_bytes: int = Field(default=1024**3, gt=0)
    photo_site_bytes: int = Field(default=8 * 1024**3, gt=0)
    photo_user_objects: int = Field(default=10000, gt=0)
    photo_site_objects: int = Field(default=100000, gt=0)
    photo_disk_path: str = "/"
    photo_disk_min_free_bytes: int = Field(default=2 * 1024**3, gt=0)
    lease_seconds: int = Field(default=180, ge=3, le=900)
    payload_ttl_seconds: int = Field(default=86400, ge=60, le=86400)
    result_ttl_seconds: int = Field(default=604800, ge=60, le=604800)
    global_concurrency: int = Field(default=2, ge=1, le=4)
    user_concurrency: int = Field(default=1, ge=1, le=1)
    ai_creates_per_minute: int = Field(default=6, ge=1, le=100)
    content_key_file: str | None = None
    health_content_key_file: str | None = None
    dispatch_marker_file: str | None = None
    recipe_catalog_dir: str = "/run/recipes"

    @model_validator(mode="after")
    def safe(self):
        if self.provider == "deepseek":
            if not (
                self.allow_real_ai
                and self.auth_mode == "account"
                and self.database_url.startswith("postgresql")
                and self.content_key_file
                and self.dispatch_marker_file
                and self.real_ai_policy_file
                and not self.mock_auto_allowance
                and not self.mock_recognition_fixture_file
                and (
                    not self.deepseek_key_file
                    if (self.environment == "production" and self.service_role == "api")
                    else bool(self.deepseek_key_file)
                )
            ):
                raise ValueError(
                    "real vision requires explicit isolated deployment configuration"
                )
        elif self.allow_real_ai:
            raise ValueError("real AI cannot be enabled in mock mode")
        if self.environment == "production":
            if (
                self.auth_mode != "account"
                or self.provider not in {"mock", "deepseek"}
                or (self.service_role == "maintenance" and self.provider != "mock")
                or not self.database_url.startswith("postgresql")
                or self.mock_mail_capture
                or self.mock_recognition_fixture_file
                or (
                    self.service_role != "maintenance"
                    and (not self.content_key_file or not self.dispatch_marker_file)
                )
                or (self.service_role == "api" and not self.health_content_key_file)
            ):
                raise ValueError(
                    "production requires account authentication, PostgreSQL and service keys"
                )
        if self.auth_mode == "legacy_mock" and (
            not self.mock_access_token
            or len(self.mock_access_token.get_secret_value()) < 24
        ):
            raise ValueError("local mock token must have at least 24 characters")
        if self.auth_mode == "legacy_mock" and self.environment != "test":
            raise ValueError("legacy mock auth is test-only")
        if self.auth_mode == "account" and (
            not self.auth_pepper or len(self.auth_pepper.get_secret_value()) < 32
        ):
            raise ValueError("account auth requires a separate random pepper")
        if self.mock_mail_capture and self.environment != "test":
            raise ValueError("mail capture is isolated-test-only")
        if self.mock_recognition_fixture_file and (
            self.environment != "test" or self.provider != "mock"
        ):
            raise ValueError("recognition fixtures are mock-test-only")
        if self.mock_auto_allowance and (
            self.environment not in {"test", "production"} or self.provider != "mock"
        ):
            raise ValueError("synthetic allowances require mock mode")
        return self
