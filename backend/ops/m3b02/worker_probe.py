"""Validation-only entry point. Its append log lives outside PostgreSQL."""

import os
from pathlib import Path

from app import worker
from app.gateway_provider import FakeProvider

state = Path(os.environ.get("DRILL_STATE", "/run/ai-test"))


def record(event):
    with (state / "worker-events").open("a") as out:
        out.write(event + "\n")


class CountingFake(FakeProvider):
    def execute(self, kind, request):
        record("call")
        return super().execute(kind, request)


def crash_if_requested(stage):
    trigger = state / "crash"
    if trigger.exists() and trigger.read_text() == stage:
        trigger.unlink()
        record("crash:" + stage)
        os._exit(91)


original = worker.Worker.run_one


def run_one(self):
    return original(self, hook=crash_if_requested)


if __name__ == "__main__":
    worker.FakeProvider = CountingFake
    worker.Worker.run_one = run_one
    # Let Docker's restart policy arm even if a crash is requested on first work.
    record("boot")
    worker.main()
