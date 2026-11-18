"""Verify the exact Uvicorn proxy trust boundary used by isolated staging."""

import asyncio
import pytest
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware


@pytest.mark.parametrize(
    "peer,forwarded,expected,scheme",
    [
        ("172.29.218.2", b"198.51.100.10", "198.51.100.10", "https"),
        ("172.29.218.2", b"198.51.100.11", "198.51.100.11", "https"),
        ("172.29.218.3", b"198.51.100.10", "172.29.218.3", "http"),
        ("127.0.0.1", b"198.51.100.10", "127.0.0.1", "http"),
    ],
)
def test_exact_proxy_peer(peer, forwarded, expected, scheme):
    observed = {}

    async def app(scope, receive, send):
        observed.update(scope)

    middleware = ProxyHeadersMiddleware(app, trusted_hosts=["172.29.218.2"])
    scope = {
        "type": "http",
        "scheme": "http",
        "client": (peer, 12345),
        "headers": [(b"x-forwarded-for", forwarded), (b"x-forwarded-proto", b"https")],
    }
    asyncio.run(middleware(scope, None, None))
    assert observed["client"][0] == expected
    assert observed["scheme"] == scheme
