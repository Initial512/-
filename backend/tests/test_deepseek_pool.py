"""Provider pool regressions over local socketpairs, with zero outbound network."""

from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPSConnection
import socket
import ssl
from threading import Event, Lock, Thread

import pytest

from app.deepseek_provider import ENDPOINT, ProviderDisabled
from app.deepseek_transport import LiveHTTPSTransport
from app.gateway_provider import ProviderFailure
from test_m3b01 import key_file

OK = b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}"
CLOSE = b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{}"
TRUNCATED = b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\n{}"
IDLE_CLOSE = (
    b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nX-Test: close-after-response\r\n\r\n{}"
)
INFORMATIONAL = b"HTTP/1.1 103 Early Hints\r\n\r\n"
CHUNKED_HEAD = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n"
CHUNKED_BODY = CHUNKED_HEAD + b"2\r\n{}\r\n"
CHUNKED = CHUNKED_BODY + b"0\r\nX-Test: complete\r\n\r\n"
TRUNCATED_CHUNKED = (
    CHUNKED_BODY,
    CHUNKED_BODY + b"0\r\nX-Test: incomplete",
    CHUNKED_BODY + b"0\r\nX-Test: complete line\r\n",
)
TRUNCATED_FRAMING = (
    b"2\r\n{}\r",
    b"2\r\n{}\n",
    b"2\r\n{}\r\n0\r",
    b"3\r\n{}",
)


@pytest.fixture
def pool(tmp_path):
    threads, replies, received, opened = [], [], [], []
    lock = Lock()
    release, server_closed = Event(), Event()

    def serve(sock):
        with sock, sock.makefile("rb") as request:
            while line := request.readline():
                headers = {}
                while (header := request.readline()) not in (b"\r\n", b""):
                    name, value = header.split(b":", 1)
                    headers[name.lower()] = value.strip()
                request.read(int(headers[b"content-length"]))
                with lock:
                    received.append(line)
                    reply = replies.pop(0) if replies else OK
                if reply is None:
                    release.wait(3)
                    return
                try:
                    sock.sendall(reply)
                except OSError:
                    return
                if reply in (CLOSE, TRUNCATED, *TRUNCATED_CHUNKED):
                    return
                if reply.removeprefix(CHUNKED_HEAD) in TRUNCATED_FRAMING:
                    return
                if reply == IDLE_CLOSE:
                    sock.shutdown(socket.SHUT_RDWR)
                    server_closed.set()
                    return

    class LocalConnection(HTTPSConnection):
        def getresponse(self):
            self.last_response = super().getresponse()
            return self.last_response

        def connect(self):
            server, self.sock = socket.socketpair()
            thread = Thread(target=serve, args=(server,), daemon=True)
            with lock:
                opened.append(self)
                threads.append(thread)
            thread.start()

    transport = LiveHTTPSTransport(key_file(tmp_path), LocalConnection)
    yield transport, replies, received, opened, server_closed
    release.set()
    transport.close()
    for thread in threads:
        thread.join(timeout=3)
        assert not thread.is_alive()


def post(transport, timeout=2):
    return transport.post(ENDPOINT, {}, {}, timeout)


def test_concurrent_requests_reuse_bounded_connections_and_close_on_shutdown(pool):
    transport, _, received, opened, _ = pool
    with ThreadPoolExecutor(max_workers=8) as executor:
        assert [
            response.body
            for response in executor.map(lambda _: post(transport), range(32))
        ] == [b"{}"] * 32
    assert 1 <= len(opened) <= 4
    assert len(received) == 32
    transport.close()
    assert all(connection.sock is None for connection in opened)
    with pytest.raises(ProviderDisabled):
        post(transport)


def test_server_close_and_broken_response_are_never_replayed(pool):
    transport, replies, received, opened, _ = pool
    replies.extend([CLOSE, TRUNCATED, OK])
    assert post(transport).body == b"{}"
    with pytest.raises(ConnectionError):
        post(transport)
    assert len(received) == 2
    assert post(transport).body == b"{}"
    assert len(received) == len(opened) == 3


def test_complete_fixed_and_chunked_responses_reuse_one_connection(pool):
    transport, replies, received, opened, _ = pool
    replies.extend([OK, CHUNKED, OK])
    assert [post(transport).body for _ in range(3)] == [b"{}"] * 3
    assert len(received) == 3
    assert len(opened) == 1


def test_chunked_framing_accepts_extensions_and_trailers_on_keep_alive(pool):
    transport, replies, received, opened, _ = pool
    replies.extend(
        [
            CHUNKED_HEAD + b"1\r\n{\r\n1\r\n}\r\n0\r\n\r\n",
            CHUNKED_HEAD
            + (
                b'01 \t; flag; value = "semi;quote\\"slash\\\\\t\xff"\r\n{\r\n'
                b"1;token=a-b\r\n}\r\n00; end=yes\r\nX-Test: complete\r\nX-Empty:\r\n\r\n"
            ),
        ]
    )
    for _ in range(2):
        result = post(transport)
        assert (result.status, result.body) == (200, b"{}")
    assert len(received) == 2
    assert len(opened) == 1


@pytest.mark.parametrize(
    "body",
    [
        b"2\r\n{}xx0\r\n\r\n",
        b"1\r\n{\r\n1\r\n}xx0\r\n\r\n",
        *TRUNCATED_FRAMING,
        b"2\r\n{}\r\n0\n\r\n",
        b"2\r\n{}\r\n0\r\r\n\r\n",
        b"2\n{}\r\n0\r\n\r\n",
        b"g\r\n{}\r\n0\r\n\r\n",
        b"+2\r\n{}\r\n0\r\n\r\n",
        b"0x2\r\n{}\r\n0\r\n\r\n",
        b"2;=invalid\r\n{}\r\n0\r\n\r\n",
        b"2\r\n{}\r\n0\r\nX-Test: line\n\r\n",
        b"2\r\n{}\r\n0\r\nX-Test: stray\rCR\r\n\r\n",
        b"2\r\n{}\r\n0\r\n\n",
    ],
    ids=[
        "wrong-data-crlf",
        "wrong-second-data-crlf",
        "data-cr-only-eof",
        "data-lf-only-eof",
        "last-size-cr-only-eof",
        "short-chunk-data",
        "last-size-lf-only",
        "last-size-extra-cr",
        "data-size-lf-only",
        "non-hex-size",
        "signed-size",
        "prefixed-size",
        "bad-extension",
        "trailer-lf-only",
        "trailer-embedded-cr",
        "trailer-empty-lf-only",
    ],
)
def test_invalid_chunked_framing_discards_body_and_connection_without_replay(
    pool, body
):
    transport, replies, received, opened, _ = pool
    assert post(transport).body == b"{}"  # Start with an existing idle connection.
    for count in range(1, 6):
        replies.append(CHUNKED_HEAD + body)
        with pytest.raises(ConnectionError, match="malformed provider HTTP response"):
            post(transport)
        assert opened[-1].sock is None
        assert opened[-1].last_response.isclosed()
        assert not opened[-1].last_response.chunked_end_verified
        assert not transport._idle
        assert len(received) == count + 1
        assert len(opened) == count
    assert post(transport).body == b"{}"
    assert post(transport).body == b"{}"
    assert len(received) == 8
    assert len(opened) == 6


def test_chunked_framing_over_limit_discards_partial_body(pool, monkeypatch):
    from app import deepseek_transport

    transport, replies, received, opened, _ = pool
    replies.append(CHUNKED_HEAD + b"4\r\n1234\r\n0\r\n\r\n")
    monkeypatch.setattr(deepseek_transport, "MAX_RESPONSE_BYTES", 2)
    with pytest.raises(ProviderFailure, match="response_limit"):
        post(transport)
    assert opened[0].sock is None
    assert not transport._idle
    assert post(transport).body == b"{}"
    assert len(received) == len(opened) == 2


@pytest.mark.parametrize(
    "reply",
    [TRUNCATED, *TRUNCATED_CHUNKED],
    ids=["fixed-short-read", "missing-last-chunk", "partial-trailer", "missing-trailer-terminator"],
)
def test_incomplete_response_discards_body_and_releases_connection_slot(pool, reply):
    transport, replies, received, opened, _ = pool
    # More failures than pool slots ensure a leaked slot cannot hide.
    for _ in range(5):
        replies.append(reply)
        with pytest.raises(ConnectionError):
            post(transport)
        assert opened[-1].sock is None
    assert len(received) == len(opened) == 5
    assert post(transport).body == b"{}"
    assert len(received) == len(opened) == 6


def test_deadline_discards_connection_and_allows_next_request(pool):
    transport, replies, received, opened, _ = pool
    replies.append(None)
    with pytest.raises(TimeoutError):
        post(transport, timeout=0.15)
    assert len(received) == 1
    assert post(transport).body == b"{}"
    assert len(received) == len(opened) == 2


def test_oversized_response_is_bounded_and_discards_connection(pool, monkeypatch):
    from app import deepseek_transport

    transport, replies, received, opened, _ = pool
    replies.append(b"HTTP/1.1 200 OK\r\nContent-Length: 32\r\n\r\n" + b"x" * 32)
    monkeypatch.setattr(deepseek_transport, "MAX_RESPONSE_BYTES", 8)
    assert post(transport).body == b"x" * 9
    assert post(transport).body == b"{}"
    assert len(received) == len(opened) == 2


def test_confirmed_idle_eof_is_discarded_before_sending(pool):
    transport, replies, received, opened, closed = pool
    replies.append(IDLE_CLOSE)
    assert post(transport).body == b"{}"
    assert closed.wait(2)
    assert post(transport).body == b"{}"
    assert len(received) == len(opened) == 2


def test_nonfinal_response_connection_is_discarded(pool):
    transport, replies, received, opened, _ = pool
    replies.append(INFORMATIONAL)
    assert post(transport).status == 103
    assert opened[0].sock is None
    assert post(transport).status == 200
    assert len(received) == len(opened) == 2


@pytest.mark.parametrize("error", [TimeoutError, ssl.SSLCertVerificationError])
def test_connect_or_certificate_failure_releases_pool_slot_without_resending(
    tmp_path, error
):
    class Failure(HTTPSConnection):
        def connect(self):
            raise error

    transport = LiveHTTPSTransport(key_file(tmp_path), Failure)
    try:
        for _ in range(6):
            with pytest.raises(error):
                post(transport)
        assert not transport._idle
    finally:
        transport.close()


def test_connection_deadline_returns_without_waiting_for_slow_dns_and_never_sends(
    tmp_path,
):
    started, allow_finish, closed = Event(), Event(), Event()

    class SlowConnect(HTTPSConnection):
        def connect(self):
            started.set()
            assert allow_finish.wait(3)

        def request(self, *args, **kwargs):
            pytest.fail("timed-out connector must never send HTTP")

        def close(self):
            closed.set()
            super().close()

    transport = LiveHTTPSTransport(key_file(tmp_path), SlowConnect)
    try:
        with pytest.raises(TimeoutError):
            post(transport, timeout=0.15)
        assert started.is_set()
        assert not closed.is_set()
    finally:
        allow_finish.set()
        transport.close()
    assert closed.wait(2)
