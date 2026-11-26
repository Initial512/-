"""Fixed-host HTTPS transport used by the reviewed DeepSeek worker."""

import http.client
import os
from pathlib import Path
import re
import socket
import ssl
import stat
import time
from threading import BoundedSemaphore, Event, Lock, Thread, Timer
from pydantic import SecretStr
from app.deepseek_provider import ENDPOINT, HTTPResponse, ProviderDisabled, encode_body
from app.gateway_provider import ProviderFailure

HOST, PORT, PATH = "api.deepseek.com", 443, "/chat/completions"
BALANCE_PATH = "/user/balance"
# Flipping this requires the separate written M3-B.1 approval (model, call cap,
# per-call/total spend cap, time window, key custody). Never set by config/env.
LIVE_NETWORK_APPROVED = False
MAX_REQUEST_BYTES = 7 * 1024 * 1024
MAX_RESPONSE_BYTES = 1024 * 1024
CONNECT_TIMEOUT = 10
TOTAL_TIMEOUT = 60
POOL_SIZE = 4
IDLE_TIMEOUT = 20
MAX_CHUNK_LINE = 65536

# RFC 9112 section 7.1.1 and RFC 9110 section 5.6. The repeated tokens,
# whitespace and quoted characters are possessive to bound backtracking.
_TOKEN = rb"[!#$%&'*+.^_`|~0-9A-Za-z-]++"
_QUOTED_STRING = rb'"(?:[\t !#-\[\]-~\x80-\xff]|\\[\t\x20-\x7e\x80-\xff])*+"'
_CHUNK_SIZE_LINE = re.compile(
    rb"""
    ([0-9A-Fa-f]++)
    (?: [ \t]*+ ; [ \t]*+ %s
        (?: [ \t]*+ = [ \t]*+ (?:%s|%s) )?+
    )*+
    \r\n
    """
    % (_TOKEN, _TOKEN, _QUOTED_STRING),
    re.VERBOSE,
)


class ConnectionStillOpening(TimeoutError):
    """The connector retains the lease until it can close its socket."""


class StrictChunkedResponse(http.client.HTTPResponse):
    """Verify chunk boundaries while retaining http.client's bounded body reads."""

    chunked_end_verified = False

    def _read_next_chunk_size(self):
        line = self.fp.readline(MAX_CHUNK_LINE + 1)
        if len(line) > MAX_CHUNK_LINE:
            raise http.client.LineTooLong("chunk size")
        match = _CHUNK_SIZE_LINE.fullmatch(line)
        if match is None:
            raise http.client.IncompleteRead(b"")
        return int(match[1], 16)

    def _get_chunk_left(self):
        # http.client uses None before the first size line and 0 after the
        # data bytes of a non-final chunk have been consumed.
        if self.chunk_left == 0 and self._safe_read(2) != b"\r\n":
            raise http.client.IncompleteRead(b"")
        if not self.chunk_left:
            self.chunk_left = self._read_next_chunk_size()
            if self.chunk_left == 0:
                self._read_and_discard_trailer()
                self._close_conn()
                self.chunk_left = None
        return self.chunk_left

    def _read_and_discard_trailer(self):
        max_trailers = 100
        for _ in range(max_trailers + 1):
            line = self.fp.readline(MAX_CHUNK_LINE + 1)
            if len(line) > MAX_CHUNK_LINE:
                raise http.client.LineTooLong("trailer line")
            if not line.endswith(b"\r\n") or line.find(b"\r", 0, -2) != -1:
                raise http.client.IncompleteRead(b"")
            if line == b"\r\n":
                self.chunked_end_verified = True
                return
        raise http.client.HTTPException("too many trailer fields")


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
        if (
            connection_factory is None
            or connection_factory is http.client.HTTPSConnection
        ):
            if not LIVE_NETWORK_APPROVED and not balance_only:
                raise ProviderDisabled("live DeepSeek network is not approved")
            connection_factory = http.client.HTTPSConnection  # pragma: no cover
        self._key = load_api_key(key_file)
        self._balance_only = balance_only
        self._connect, self._clock = connection_factory, clock
        self._context = tls_context()
        self._slots = BoundedSemaphore(POOL_SIZE)
        self._pool_lock = Lock()
        self._idle = []
        self._closed = False

    def close(self):
        with self._pool_lock:
            self._closed = True
            for _, connection in self._idle:
                connection.close()
            self._idle.clear()

    def _take_idle(self):
        with self._pool_lock:
            if self._closed:
                raise ProviderDisabled("provider transport is closed")
            while self._idle:
                returned, connection = self._idle.pop()
                if self._clock() - returned < IDLE_TIMEOUT and self._idle_socket_open(
                    connection.sock
                ):
                    return connection
                connection.close()

    @staticmethod
    def _idle_socket_open(sock):
        if not isinstance(sock, socket.socket):
            return False
        try:
            sock.setblocking(False)
            # A quiet connection would block. EOF or unsolicited application
            # bytes mean it must not carry the next request.
            sock.recv(1)
        except (BlockingIOError, ssl.SSLWantReadError):
            return True
        except OSError:
            return False
        return False

    def _release(self, connection, reusable):
        with self._pool_lock:
            if reusable and not self._closed:
                self._idle.append((self._clock(), connection))
            elif connection is not None:
                connection.close()

    def _connect_with_timeout(self, connection, timeout):
        if not isinstance(connection, http.client.HTTPSConnection):
            connection.connect()
            return

        # The socket timeout does not cover system DNS or the cumulative cost
        # of address attempts plus TLS. No HTTP request runs in this thread.
        lock, finished = Lock(), Event()
        abandoned, failure = False, None

        def connect():
            nonlocal failure
            try:
                connection.connect()
            except BaseException as exc:
                failure = exc
            finally:
                with lock:
                    if abandoned:
                        try:
                            connection.close()
                        finally:
                            self._slots.release()
                    finished.set()

        Thread(target=connect, daemon=True).start()
        if not finished.wait(timeout):
            with lock:
                if not finished.is_set():
                    abandoned = True
                    raise ConnectionStillOpening("provider connection deadline")
            raise TimeoutError("provider connection deadline")
        if failure is not None:
            raise failure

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

        def remaining():
            left = deadline - self._clock()
            if left <= 0:
                raise TimeoutError("provider deadline")
            return left

        if not self._slots.acquire(timeout=remaining()):
            raise TimeoutError("provider deadline")
        conn, watchdog, response = None, None, None
        reusable, owns_slot = False, True
        try:
            conn = self._take_idle()
            if conn is None:
                # http.client ignores *_PROXY variables and never follows redirects.
                connect_timeout = min(CONNECT_TIMEOUT, remaining())
                conn = self._connect(
                    HOST,
                    PORT,
                    timeout=connect_timeout,
                    context=self._context,
                )
                if isinstance(conn, http.client.HTTPSConnection):
                    conn.response_class = StrictChunkedResponse
                try:
                    self._connect_with_timeout(conn, min(connect_timeout, remaining()))
                except ConnectionStillOpening:
                    conn, owns_slot = None, False
                    raise
            connected = conn.sock

            def interrupt():
                try:
                    connected.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

            if isinstance(connected, socket.socket):
                # A socket timeout alone permits slow headers or trickling chunks
                # to consume a fresh timeout per read. Stop IO at the absolute deadline.
                watchdog = Timer(remaining(), interrupt)
                watchdog.daemon = True
                watchdog.start()
            connected.settimeout(remaining())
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
            connected.settimeout(remaining())
            response = conn.getresponse()
            framed = isinstance(response, http.client.HTTPResponse)
            chunks, size = [], 0
            while size <= MAX_RESPONSE_BYTES:
                connected.settimeout(remaining())
                chunk = response.read1(min(65536, MAX_RESPONSE_BYTES + 1 - size))
                if chunk:
                    chunks.append(chunk)
                    size += len(chunk)
                if not chunk or (framed and response.isclosed()):
                    if framed and response.length:
                        raise http.client.IncompleteRead(b"", response.length)
                    break
            remaining()
            if framed and response.chunked:
                # Stop at the existing size limit without exposing a partial
                # chunked body or draining an unbounded response.
                if size > MAX_RESPONSE_BYTES:
                    raise ProviderFailure("response_limit")
                if not getattr(response, "chunked_end_verified", False):
                    raise http.client.IncompleteRead(b"")
            reusable = (
                size <= MAX_RESPONSE_BYTES
                and framed
                and response.status == 200
                and response.isclosed()
                and not response.will_close
                and conn.sock is connected
                and not self._balance_only
            )
            return HTTPResponse(
                response.status, b"".join(chunks)[: MAX_RESPONSE_BYTES + 1]
            )
        except (OSError, http.client.HTTPException) as exc:
            remaining()  # Treat IO interrupted by the watchdog as a timeout.
            if isinstance(exc, http.client.HTTPException):
                raise ConnectionError("malformed provider HTTP response") from None
            raise
        finally:
            try:
                if watchdog is not None:
                    watchdog.cancel()
                    watchdog.join()  # The watchdog must never affect the next lease.
                    reusable = reusable and self._clock() < deadline
                try:
                    if isinstance(response, http.client.HTTPResponse):
                        response.close()
                finally:
                    self._release(conn, reusable)
            finally:
                if owns_slot:
                    self._slots.release()
