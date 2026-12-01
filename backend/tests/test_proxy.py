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


def test_peer_limit_counts_the_client_resolved_by_trusted_proxy():
    """Admission uses the forwarded client only when the exact proxy sent it."""
    from app.main import RequestLimits

    release = asyncio.Event()
    entered = []

    async def inner(scope, receive, send):
        entered.append(scope["client"][0])
        await receive()
        await release.wait()
        await send({"type": "http.response.start", "status": 202, "headers": []})
        await send({"type": "http.response.body", "body": b"{}"})

    def authenticate(_group, _credentials):
        raise AssertionError("ordinary routes authenticate in the handler")

    app = ProxyHeadersMiddleware(
        RequestLimits(
            inner,
            max_body_bytes=1024,
            photo_upload_concurrency=1,
            authenticate=authenticate,
            peer_limit=2,
        ),
        trusted_hosts=["172.29.218.2"],
    )

    async def call(peer, forwarded):
        sent = []

        async def receive():
            return {"type": "http.request", "body": b"{}", "more_body": False}

        async def send(message):
            sent.append(message)

        scope = {
            "type": "http",
            "method": "POST",
            "path": "/v1/sync/pull",
            "scheme": "http",
            "client": (peer, 12345),
            "headers": [(b"x-forwarded-for", forwarded)],
            "query_string": b"",
            "root_path": "",
        }
        await app(scope, receive, send)
        return sent[0]["status"], dict(sent[0]["headers"]).get(b"retry-after")

    async def run():
        held = [
            asyncio.create_task(call(peer, forwarded))
            for peer, forwarded in [
                ("172.29.218.2", b"198.51.100.10"),
                ("172.29.218.2", b"198.51.100.10"),
                ("172.29.218.2", b"198.51.100.11"),
                ("172.29.218.3", b"198.51.100.12"),
                ("172.29.218.3", b"198.51.100.13"),
            ]
        ]
        while len(entered) < len(held):
            await asyncio.sleep(0)
        # The same forwarded client is full; a forged header from an untrusted
        # peer still counts against that peer's own address.
        assert await call("172.29.218.2", b"198.51.100.10") == (429, b"5")
        assert await call("172.29.218.3", b"198.51.100.14") == (429, b"5")
        assert sorted(entered) == [
            "172.29.218.3",
            "172.29.218.3",
            "198.51.100.10",
            "198.51.100.10",
            "198.51.100.11",
        ]
        release.set()
        assert [await task for task in held] == [(202, None)] * len(held)
        assert await call("172.29.218.2", b"198.51.100.10") == (202, None)

    asyncio.run(asyncio.wait_for(run(), 10))
