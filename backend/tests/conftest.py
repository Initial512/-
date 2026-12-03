import socket
from contextlib import contextmanager
import os
from pathlib import Path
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


@pytest.fixture
def baseline_food_system():
    """Food prompt used for the previously recorded wire and probe digests."""
    return (
        (Path(__file__).parent / "fixtures" / "m3b1-food-system.txt")
        .read_text(encoding="utf-8")
        .removesuffix("\n")
    )


@pytest.fixture
def historical_recognition_admission(monkeypatch):
    """Replay tasks created before v2-only admission without a live fallback."""
    from app import queue
    from app.provider import BUNDLE

    @contextmanager
    def admit(system=None):
        version = BUNDLE["food_prompt_version"]
        with monkeypatch.context() as scoped:
            scoped.setattr(queue, "prompt_version", lambda _kind: version)
            scoped.setattr(
                queue,
                "freeze_recognition_prompt",
                lambda: {
                    "version": version,
                    "system": BUNDLE["food_system"] if system is None else system,
                    "user": BUNDLE["food_user"],
                },
            )
            yield

    return admit


@pytest.fixture
def historical_probe_bundle(tmp_path, baseline_food_system, monkeypatch):
    import json

    from ops.m3b1 import probe

    # Replay the manifest's original bundle while leaving the actual probe unchanged.
    root = tmp_path / "historical-probe"
    (root / "prompts").mkdir(parents=True)
    (root / "contracts").symlink_to(
        probe.BACKEND / "contracts", target_is_directory=True
    )
    bundle = probe.BUNDLE | {"food_system": baseline_food_system}
    (root / "prompts" / "bundle.json").write_text(
        json.dumps(bundle, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    monkeypatch.setattr(probe, "BACKEND", root)
    monkeypatch.setitem(probe.BUNDLE, "food_system", baseline_food_system)
    return root
