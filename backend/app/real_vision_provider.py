"""Vision-only integration of the reviewed HTTPS transport for the queue Worker."""

from http.client import HTTPSConnection

from app.deepseek_provider import (
    ENDPOINT,
    MODEL,
    decode_completion_response,
    prepare_body,
)
from app.deepseek_transport import LiveHTTPSTransport
from app.gateway_provider import ProviderFailure


class RealVisionProvider:
    def __init__(self, cfg):
        self.transport = LiveHTTPSTransport(
            cfg.deepseek_key_file, connection_factory=HTTPSConnection
        )

    def execute(self, kind, request):
        if kind != "recognition":
            raise ValueError("only vision is approved")
        body = prepare_body(kind, request)
        try:
            response = self.transport.post(ENDPOINT, body, {}, 60)
        except TimeoutError:
            raise ProviderFailure("timeout") from None
        except (ConnectionError, OSError):
            raise ProviderFailure("disconnect") from None
        result = decode_completion_response(response)
        if (
            result.get("model") != MODEL
            or (result.usage_verified and result["usage"]["completion_tokens"] > body["max_tokens"])
        ):
            raise ProviderFailure("unknown", raw_response=result)
        return result
