"""DeepSeek wire adapter preparation. B0 ships NO live HTTP transport."""

from dataclasses import dataclass, field
import json
from typing import Protocol
from pydantic import SecretStr
from app.gateway_provider import ProviderFailure
from app.provider import BUNDLE
from app.schemas import decode_jpeg

ENDPOINT = "https://api.deepseek.com/chat/completions"
MODEL = "deepseek-flash"
DOC_VERSION = "DeepSeek-V4.1-Flash-1017/2026-11-18"


class CompletionResponse(dict):
    """Retain original response JSON; validation metadata is not a provider field."""

    usage_verified = False


def verified_usage(usage):
    keys = (
        "prompt_tokens",
        "completion_tokens",
        "total_tokens",
        "prompt_cache_hit_tokens",
        "prompt_cache_miss_tokens",
    )
    if not isinstance(usage, dict) or any(
        type(usage.get(k)) is not int or not 0 <= usage[k] <= 1_000_000_000
        for k in keys
    ):
        return False
    if (
        usage["total_tokens"] != usage["prompt_tokens"] + usage["completion_tokens"]
        or usage["prompt_tokens"]
        != usage["prompt_cache_hit_tokens"] + usage["prompt_cache_miss_tokens"]
    ):
        return False
    details = usage.get("prompt_tokens_details")
    return details is None or (
        isinstance(details, dict)
        and type(details.get("cached_tokens")) is int
        and details["cached_tokens"] == usage["prompt_cache_hit_tokens"]
    )


def encode_body(body):
    """Exact wire bytes; byte-identical to the client's JSON.stringify(body)."""
    return json.dumps(
        body, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode("utf-8")


class ProviderDisabled(Exception):
    pass


@dataclass
class HTTPResponse:
    status: int
    body: bytes = field(repr=False)


class HTTPTransport(Protocol):
    offline: bool

    def post(
        self, url: str, body: dict, headers: dict, timeout: int
    ) -> HTTPResponse: ...


class DisabledHTTPTransport:
    offline = False

    def post(self, *args, **kwargs):
        raise ProviderDisabled("live HTTP transport is disabled in M3-B.0")


class FakeHTTPTransport:
    offline = True

    def __init__(self, outcome):
        self.outcome, self.calls = outcome, []

    def post(self, url, body, headers, timeout):
        self.calls.append((url, body, headers, timeout))
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def prepare_body(kind, body):
    """Lock everything except the already-validated business content."""
    maximum = 2048 if kind == "recognition" else 700
    expected = {"model", "messages", "max_tokens", "stream", "thinking"}
    if kind == "recipe":
        expected.add("response_format")
    if kind not in {"recognition", "recipe"} or set(body) != expected:
        raise ValueError("invalid provider contract")
    if (
        body["model"] not in {MODEL, "mock-offline-v1"}
        or type(body["max_tokens"]) is not int
        or body["max_tokens"] != maximum
        or body["stream"] is not False
        or body["thinking"] != {"type": "disabled"}
    ):
        raise ValueError("provider parameters are server controlled")
    messages = body["messages"]
    system = BUNDLE["food_system" if kind == "recognition" else "recipe_system"]
    if (
        not isinstance(messages, list)
        or not messages
        or messages[0] != {"role": "system", "content": system}
    ):
        raise ValueError("system prompt mismatch")
    if kind == "recognition":
        if (
            len(messages) != 2
            or set(messages[1]) != {"role", "content"}
            or messages[1]["role"] != "user"
        ):
            raise ValueError("invalid image message")
        parts = messages[1]["content"]
        if (
            not isinstance(parts, list)
            or len(parts) != 2
            or set(parts[0]) != {"type", "text"}
            or parts[0]["type"] != "text"
            or not isinstance(parts[0]["text"], str)
            or set(parts[1]) != {"type", "image_url"}
            or parts[1]["type"] != "image_url"
            or set(parts[1]["image_url"]) != {"url"}
        ):
            raise ValueError("only one inline JPEG is permitted")
        url = parts[1]["image_url"]["url"]
        if not isinstance(url, str) or not url.startswith("data:image/jpeg;base64,"):
            raise ValueError("external images and files are disabled")
        # Same strict base64/JPEG/size/verify rules as the API boundary, decoded
        # once; the former self-computed digest round-trip proved nothing.
        decode_jpeg(url.split(",", 1)[1])
    else:
        if (
            body["response_format"] != {"type": "json_object"}
            or not 2 <= len(messages) <= 14
            or len(messages) % 2
        ):
            raise ValueError("invalid recipe history")
        for i, message in enumerate(messages[1:], 1):
            if (
                set(message) != {"role", "content"}
                or message["role"] != ("user" if i % 2 else "assistant")
                or not isinstance(message["content"], str)
            ):
                raise ValueError("invalid recipe message")
    return {**body, "model": MODEL}


class DeepSeekProvider:
    def __init__(self, transport=None, api_key: SecretStr | None = None):
        if api_key is not None:
            raise ProviderDisabled("real credentials are prohibited in M3-B.0")
        self.transport = transport or DisabledHTTPTransport()

    def preflight(self):
        # No ENVIRONMENT=test default or mere credential can authorize real dispatch.
        if (
            not isinstance(self.transport, FakeHTTPTransport)
            or not self.transport.offline
        ):
            raise ProviderDisabled("only injected offline HTTP is enabled in M3-B.0")

    def execute(self, kind, request):
        self.preflight()
        body = prepare_body(kind, request)
        try:
            response = self.transport.post(
                ENDPOINT,
                body,
                {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer offline-fixture-not-a-key",
                },
                60,
            )
        except TimeoutError:
            raise ProviderFailure("timeout") from None
        except (ConnectionError, OSError):
            raise ProviderFailure("disconnect") from None
        return decode_completion_response(response)


def decode_completion_response(response):
    # Limit retained response size. Unknown cost remains held on any error.
    if len(response.body) > 1024 * 1024:
        raise ProviderFailure("response_limit")
    text = response.body.decode("utf-8", errors="replace")
    try:

        def invalid_constant(_):
            raise ValueError("non-JSON constant")

        raw = json.loads(text, parse_constant=invalid_constant)
        if not isinstance(raw, dict):
            raw = {"_raw_text": text}
    except ValueError:
        raw = {"_raw_text": text}
    if not 200 <= response.status < 300:
        code = {
            400: "invalid",
            401: "auth",
            402: "balance",
            408: "timeout",
            413: "response_limit",
            422: "invalid",
            429: "429",
        }.get(response.status, "5xx" if response.status >= 500 else "unknown")
        raise ProviderFailure(
            code, raw_response={"http_status": response.status, "response": raw}
        )
    result = CompletionResponse(raw)
    result.usage_verified = verified_usage(raw.get("usage"))
    return result
