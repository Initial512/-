"""Shared synthetic account and PostgreSQL helpers for the P2-6 evidence."""

import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import URL, create_engine

from app.config import Settings
from app.main import create_app
from app.queue import Queue
from ops.dispatch_epoch import stage
from test_auth import ai, headers, login, register_ai


def database_url(database, cluster="a"):
    return URL.create(
        "postgresql+psycopg",
        username="p26",
        database=database,
        query={"host": str(Path(os.environ["P26_LAB"]) / cluster), "port": "5432"},
    )


def pg(command, url, *args):
    return subprocess.run(
        [
            str(Path(os.environ["PGBIN"]) / command),
            "-h",
            url.query["host"],
            "-p",
            url.query["port"],
            "-U",
            url.username,
            "-d",
            url.database,
            *args,
        ],
        check=True,
    )


def dump(source, archive):
    pg("pg_dump", source, "-Fc", "--no-owner", "--no-privileges", "-f", str(archive))


def restore(target, archive, *, clean=False):
    flags = ("--clean", "--if-exists") if clean else ()
    pg(
        "pg_restore",
        target,
        "--single-transaction",
        "--exit-on-error",
        "--no-owner",
        "--no-privileges",
        *flags,
        str(archive),
    )


class Synthetic:
    def __init__(self, url, tmp_path):
        self.url = url
        self.directory = tmp_path / "dispatch"
        stage(self.directory)
        key = tmp_path / "key"
        key.touch(mode=0o600)
        key.write_bytes(os.urandom(32))
        self.config = Settings(
            database_url=url.render_as_string(hide_password=False),
            environment="test",
            provider="mock",
            allow_real_ai=False,
            content_key_file=str(key),
            dispatch_marker_file=str(self.directory / "epoch"),
            ai_creates_per_minute=100,
            access_ttl_seconds=900,
        )
        self.now = [1800000000]
        self.app = create_app(self.config, clock=self.clock)
        self.client = TestClient(self.app)
        auth = (self.client, None, self.now, self.app)
        self.tokens = login(auth, register_ai(auth))
        self.api_queue = self.app.state.queue

    def clock(self):
        return self.now[0]

    def enqueue(self, operation=None):
        return ai(self.client, self.tokens, operation or str(uuid4()))

    def submit(self, operation=None):
        response = self.enqueue(operation)
        assert response.status_code == 202, response.text
        return response.json()["request_id"]

    def status(self, request_id):
        response = self.client.get(
            "/v1/ai/requests/" + request_id, headers=headers(self.tokens)
        )
        assert response.status_code == 200, response.text
        return response.json()

    def worker_queue(self, url=None, **kwargs):
        engine = create_engine(
            url or self.url,
            pool_pre_ping=True,
            hide_parameters=True,
            connect_args={"connect_timeout": 3},
            **kwargs,
        )
        return Queue(engine, self.config, self.clock)

    def admin(self, *args):
        result = subprocess.run(
            [sys.executable, "ops/ai_maintenance.py", *args],
            env={
                **os.environ,
                "DATABASE_URL": self.config.database_url,
                "DISPATCH_MARKER_FILE": self.config.dispatch_marker_file,
                "CONTENT_KEY_FILE": self.config.content_key_file,
            },
            capture_output=True,
            text=True,
        )
        return SimpleNamespace(
            code=result.returncode, output=result.stdout + result.stderr
        )

    def close(self):
        self.client.close()
        self.app.state.engine.dispose()
