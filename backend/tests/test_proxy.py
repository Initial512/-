"""Verify the exact Uvicorn proxy trust boundary used by isolated staging."""

import asyncio
import json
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


@pytest.mark.parametrize("read_in_handler", [True, False], ids=["read", "drain"])
@pytest.mark.parametrize(
    "framing,blocked_reads",
    [
        ([], 1),
        ([(b"content-length", b"2")], 0),
        ([(b"transfer-encoding", b"chunked")], 0),
    ],
    ids=["unframed", "content-length", "chunked"],
)
def test_peer_limit_counts_the_client_resolved_by_trusted_proxy(
    read_in_handler, framing, blocked_reads
):
    """GET and POST bodies share the resolved egress while input is pending."""
    from app.main import RequestLimits

    release_body = asyncio.Event()
    release_response = asyncio.Event()
    reading = []
    responding = []

    async def inner(_scope, receive, send):
        if read_in_handler:
            while (await receive()).get("more_body", False):
                pass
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

    async def call(peer, forwarded, method, *, hold=False):
        sent = []
        received = 0

        async def receive():
            nonlocal received
            received += 1
            if received == 1:
                return {"type": "http.request", "body": b"{", "more_body": True}
            if hold:
                reading.append(scope["client"][0])
                await release_body.wait()
            return {"type": "http.request", "body": b"}"}

        async def send(message):
            sent.append(message)
            if hold and message["type"] == "http.response.start":
                responding.append(scope["client"][0])
                await release_response.wait()

        scope = {
            "type": "http",
            "method": method,
            "path": "/v1/sync/pull",
            "scheme": "http",
            "client": (peer, 12345),
            "headers": [(b"x-forwarded-for", forwarded), *framing],
            "query_string": b"",
            "root_path": "",
        }
        await app(scope, receive, send)
        start, body = sent
        retry_after = dict(start["headers"]).get(b"retry-after")
        code = json.loads(body["body"]).get("error", {}).get("code")
        return start["status"], retry_after, code, received

    async def run():
        held = [
            asyncio.create_task(call(peer, forwarded, method, hold=True))
            for peer, forwarded, method in [
                ("172.29.218.2", b"198.51.100.10", "GET"),
                ("172.29.218.2", b"198.51.100.10", "POST"),
                ("172.29.218.3", b"198.51.100.12", "POST"),
                ("172.29.218.3", b"198.51.100.13", "POST"),
            ]
        ]
        while len(reading) < len(held):
            await asyncio.sleep(0)
        limited = (429, b"5", "rate_limited", blocked_reads)
        accepted = (202, None, None, 2)
        assert await call("172.29.218.2", b"198.51.100.10", "POST") == limited
        assert await call("172.29.218.2", b"198.51.100.10", "GET") == limited
        # The untrusted peer cannot use a forwarded address to get another slot.
        assert await call("172.29.218.3", b"198.51.100.14", "GET") == limited
        assert await call("172.29.218.2", b"198.51.100.11", "GET") == accepted
        assert sorted(reading) == ["172.29.218.3"] * 2 + ["198.51.100.10"] * 2

        release_body.set()
        while len(responding) < len(held):
            await asyncio.sleep(0)
        assert await call("172.29.218.2", b"198.51.100.10", "POST") == accepted
        release_response.set()
        assert await asyncio.gather(*held) == [accepted] * len(held)

    asyncio.run(asyncio.wait_for(run(), 10))
