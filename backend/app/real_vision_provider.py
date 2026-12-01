"""Reviewed HTTPS transport for request kinds authorized by the queue."""

import time

from app.auth import Fault
from app.deepseek_provider import (
    ENDPOINT,
    MODEL,
    ProviderDisabled,
    decode_completion_response,
    prepare_body,
)
from app.deepseek_transport import LiveHTTPSTransport
from app.gateway_provider import ProviderFailure
from app.real_vision_gate import real_ai_policy


def _production_live_approval(cfg, clock=time.time):
    """Authorize live HTTPS only for a reviewed production DeepSeek worker."""
    if not (
        cfg.environment == "production"
        and cfg.service_role == "worker"
        and cfg.provider == "deepseek"
        and cfg.allow_real_ai
        and cfg.dispatch_marker_file
        and cfg.real_ai_policy_file
        and not cfg.mock_auto_allowance
    ):
        return None

    def verify():
        try:
            real_ai_policy(cfg, int(clock()))
        except Fault:
            raise ProviderDisabled(
                "live DeepSeek network policy is not active"
            ) from None

    return verify


class RealVisionProvider:
    def __init__(self, cfg, *, connection_factory=None, clock=time.time):
        self.cfg = cfg
        self._live_approval = _production_live_approval(cfg, clock=clock)
        self.transport = LiveHTTPSTransport(
            cfg.deepseek_key_file,
            connection_factory=connection_factory,
            live_approval=self._live_approval,
        )

    def preflight(self):
        if self._live_approval is not None:
            self._live_approval()

    def close(self):
        self.transport.close()

    def execute(self, kind, request):
        body = prepare_body(kind, request)
        if kind == "recognition":
            body["response_format"] = {"type": "json_object"}
        try:
            response = self.transport.post(ENDPOINT, body, {}, 60)
        except ProviderDisabled:
            raise
        except TimeoutError:
            raise ProviderFailure("timeout") from None
        except (ConnectionError, OSError):
            raise ProviderFailure("disconnect") from None
        result = decode_completion_response(response)
        if result.get("model") != MODEL or (
            result.usage_verified
            and result["usage"]["completion_tokens"] > body["max_tokens"]
        ):
            raise ProviderFailure("unknown", raw_response=result)
        return result
