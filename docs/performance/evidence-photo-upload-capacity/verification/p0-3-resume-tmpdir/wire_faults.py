"""One wire fault per targeted interruption, in a private copy of the harness."""
from starlette.responses import Response
from uvicorn.protocols.http.h11_impl import H11Protocol

marked = set()


def mark_fault(payload, kind, mode):
    kinds = ("close_after_send",) if mode == "close" else ("lost_reply", "lost_final")
    if kind in kinds and kind not in marked:
        marked.add(kind)
        return payload.replace(b"\r\n\r\n", b"\r\nx-p0-wire: " + mode.encode() + b"\r\n\r\n", 1)
    return payload


def inject_responses(app):
    async def wrapped(scope, receive, send):
        if scope["type"] == "http" and (mode := dict(scope["headers"]).get(b"x-p0-wire")):
            # Consume the marked request body, then refuse it without changing the database.
            while (await receive()).get("more_body"):
                pass
            await Response(status_code=429, headers={
                "retry-after": "5", "connection": "close", "x-p0-wire": mode.decode(),
            })(scope, receive, send)
            return
        await app(scope, receive, send)
    return wrapped


class FaultTransport:
    def __init__(self, transport):
        self.transport = transport
        self.drop = False

    def __getattr__(self, name):
        return getattr(self.transport, name)

    def write(self, data):
        if self.drop:
            return
        if b"\r\nx-p0-wire: eof\r\n" in data:
            self.drop = True
            self.transport.close()
        elif b"\r\nx-p0-wire: truncated\r\n" in data:
            self.drop = True
            self.transport.write(b"HTTP/1.1 200")
            self.transport.close()
        else:
            self.transport.write(data)


class FaultProtocol(H11Protocol):
    def connection_made(self, transport):
        super().connection_made(FaultTransport(transport))
