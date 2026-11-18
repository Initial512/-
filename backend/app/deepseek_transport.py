"""Live HTTPS transport for DeepSeek: reviewed in M3-B.0.1, NOT enabled.

Three independent locks keep it off: Settings only allows provider=mock and
allow_real_ai=False; DeepSeekProvider.preflight accepts only FakeHTTPTransport;
and this module refuses the real socket factory while LIVE_NETWORK_APPROVED is
False. Tests inject a fake connection factory and never open a socket.
"""

import http.client
import os
from pathlib import Path
import ssl
import stat
import time
from pydantic import SecretStr
from app.deepseek_provider import ENDPOINT, HTTPResponse, ProviderDisabled, encode_body

HOST, PORT, PATH = "api.deepseek.com", 443, "/chat/completions"
BALANCE_PATH = "/user/balance"
# Flipping this requires the separate written M3-B.1 approval (model, call cap,
# per-call/total spend cap, time window, key custody). Never set by config/env.
LIVE_NETWORK_APPROVED = False
MAX_REQUEST_BYTES = 7 * 1024 * 1024
MAX_RESPONSE_BYTES = 1024 * 1024
CONNECT_TIMEOUT = 10
TOTAL_TIMEOUT = 60


def tls_context():
    context = ssl.create_default_context()
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    if context.verify_mode != ssl.CERT_REQUIRED or not context.check_hostname:
        raise ProviderDisabled("TLS verification is mandatory")
    return context


def load_api_key(path):
    """Server-side restricted file only: absolute, regular, owner-only, own UID."""
    p = Path(path)
    try:
        if not p.is_absolute():
            raise ValueError()
        fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as file:
            info = os.fstat(file.fileno())
            if (
                not stat.S_ISREG(info.st_mode)
                or info.st_mode & 0o077
                or info.st_uid != os.geteuid()
                or info.st_size > 256
            ):
                raise ValueError()
            key = file.read(257).decode("ascii").strip()
        if not 20 <= len(key) <= 200 or not all(33 <= ord(c) <= 126 for c in key):
            raise ValueError()
    except (OSError, ValueError):
        raise ValueError("provider key file must be private and well formed") from None
    return SecretStr(key)


class LiveHTTPSTransport:
    offline = False

    def __init__(
        self,
        key_file,
        connection_factory=None,
        clock=time.monotonic,
        *,
        balance_only=False,
    ):
        if connection_factory is None:
            if not LIVE_NETWORK_APPROVED and not balance_only:
                raise ProviderDisabled("live DeepSeek network is not approved")
            connection_factory = http.client.HTTPSConnection  # pragma: no cover
        self._key = load_api_key(key_file)
        self._balance_only = balance_only
        self._connect, self._clock = connection_factory, clock
        self._context = tls_context()

    def __repr__(self):
        return f"LiveHTTPSTransport(host={HOST!r}, key='**********')"

    def post(self, url, body, headers, timeout):
        if self._balance_only:
            raise ProviderDisabled("balance-only transport cannot send inference")
        # Caller headers are ignored: only this transport attaches credentials.
        if url != ENDPOINT:
            raise ValueError("provider host is fixed")
        data = encode_body(body)
        if len(data) > MAX_REQUEST_BYTES:
            raise ValueError("request exceeds server bound")
        return self._request("POST", PATH, data, timeout)

    def get_balance(self):
        return self._request("GET", BALANCE_PATH, None, TOTAL_TIMEOUT)

    def _request(self, method, path, data, timeout):
        deadline = self._clock() + min(timeout, TOTAL_TIMEOUT)
        # http.client ignores *_PROXY variables and never follows redirects.
        conn = self._connect(HOST, PORT, timeout=CONNECT_TIMEOUT, context=self._context)
        try:
            conn.connect()

            def remaining():
                left = deadline - self._clock()
                if left <= 0:
                    raise TimeoutError("provider deadline")
                conn.sock.settimeout(left)

            remaining()
            conn.request(
                method,
                path,
                body=data,
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "Authorization": "Bearer " + self._key.get_secret_value(),
                    "User-Agent": "qingshi-backend",
                },
            )
            remaining()
            response = conn.getresponse()
            chunks, size = [], 0
            while size <= MAX_RESPONSE_BYTES:
                remaining()
                chunk = response.read1(65536)
                if not chunk:
                    break
                chunks.append(chunk)
                size += len(chunk)
            return HTTPResponse(
                response.status, b"".join(chunks)[: MAX_RESPONSE_BYTES + 1]
            )
        except http.client.HTTPException:
            raise ConnectionError("malformed provider HTTP response") from None
        finally:
            conn.close()
