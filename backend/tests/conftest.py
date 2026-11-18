import socket
import os
import pytest


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    original = socket.socket.connect

    def blocked(*args, **kwargs):
        if (
            os.getenv("QINGSHI_AUTH_TEST_DATABASE")
            and len(args) > 1
            and args[1][1] == 5432
        ):
            return original(*args, **kwargs)
        raise AssertionError("M1 tests prohibit all outgoing socket connections")

    monkeypatch.setattr(socket.socket, "connect", blocked)
    monkeypatch.setattr(socket, "create_connection", blocked)
