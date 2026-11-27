import re
from pydantic import Field, field_validator
from app.schemas import Strict


class Email(Strict):
    email: str = Field(min_length=3, max_length=254)

    @field_validator("email")
    @classmethod
    def normalize(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(
            r"[a-z0-9.!#$%&\x27*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}",
            value,
        ):
            raise ValueError("invalid email")
        return value


class Password(Strict):
    password: str = Field(min_length=12, max_length=128, repr=False)


class Credentials(Email, Password):
    pass


class Login(Credentials):
    device_id: str = Field(
        default="unspecified", min_length=1, max_length=100, pattern=r"^[^\x00]+$"
    )
    sync_consent: str | None = Field(default=None, min_length=1, max_length=40)


class AgreementVersions(Strict):
    terms_version: str = Field(min_length=1, max_length=40, pattern=r"^[^\x00]+$")
    privacy_version: str = Field(min_length=1, max_length=40, pattern=r"^[^\x00]+$")


class AgreementReceipt(AgreementVersions):
    accepted_at: int


LEGACY_AGREEMENTS = AgreementVersions(
    terms_version="2026-11-23.1", privacy_version="2026-11-23.1"
)
CURRENT_AGREEMENTS = AgreementVersions(
    terms_version="2026-11-26.1", privacy_version="2026-11-26.1"
)


class Registration(Login):
    agreements: AgreementVersions | None = None

    @field_validator("email")
    @classmethod
    def validate_new_email(cls, value):
        local, domain = value.split("@")
        if (
            len(local) > 64
            or local.startswith(".")
            or local.endswith(".")
            or ".." in local
            or any(
                not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                for label in domain.split(".")
            )
        ):
            raise ValueError("invalid email")
        return value


class ChallengeInput(Strict):
    token: str = Field(min_length=40, max_length=150, repr=False)


class Reset(ChallengeInput, Password):
    pass


class Refresh(Strict):
    refresh_token: str = Field(min_length=40, max_length=150, repr=False)


class Me(Strict):
    id: str
    email: str | None
    status: str
    email_verified: bool
    agreements: AgreementReceipt | None = None


class Tokens(Strict):
    access_token: str = Field(repr=False)
    refresh_token: str = Field(repr=False)
    token_type: str = "bearer"
    expires_in: int


class ChangePassword(Password):
    current_password: str = Field(min_length=1, max_length=128, repr=False)


class Message(Strict):
    status: str


class Deletion(Strict):
    status: str
    retention_days: int
