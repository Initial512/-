"""Run one isolated scenario for each interruption/transport-stage pair."""
import argparse
import errno
import json
import math
import os
import shlex
import shutil
import socket
import subprocess
import tempfile
from pathlib import Path


def inject_connect(kind, mode, watched, address, **kwargs):
    global injected
    if not injected and kind == watched and mode in ("connect", "unexpected"):
        injected = True
        if mode == "unexpected":
            raise RuntimeError("injected unexpected failure")
        raise ConnectionRefusedError(errno.ECONNREFUSED, "injected connection refusal")
    return socket.create_connection(address, **kwargs)


def inject_send(sock, kind, mode, watched, payload):
    global injected
    if not injected and kind == watched and mode == "send":
        injected = True
        raise BrokenPipeError(errno.EPIPE, "injected send failure")
    sock.sendall(payload)


injected = False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=("baseline", "candidate"))
    parser.add_argument("scratch", type=Path)
    args = parser.parse_args()
    baseline = args.phase == "baseline"
    repo = Path.cwd().resolve()
    harness = repo / "docs/performance/evidence-photo-upload-capacity"
    python = Path(os.environ["PYTHON"]).absolute()
    pgbin = Path(os.environ["PGBIN"]).resolve()
    root = args.scratch.resolve() / args.phase
    root.mkdir()
    scenario = "resume-multi-common-c1"
    cases = [(kind, phase) for kind in ("lost_reply", "lost_final") for phase in ("connect", "send")]
    if not baseline:
        cases.append(("lost_reply", "unexpected"))

    with tempfile.TemporaryDirectory(prefix=".p2-", dir=repo) as copies:
        for kind, phase in cases:
            case = f"{kind}-{phase}"
            runner = Path(copies) / case
            shutil.copytree(harness, runner,
                            ignore=shutil.ignore_patterns("results", "verification", "__pycache__"))
            shutil.copyfile(__file__, runner / "transport_faults.py")
            driver = runner / "measure_photo_upload.py"
            source = driver.read_text()
            for old, new in (
                ("from aggregate import checks_pass",
                 "from transport_faults import inject_connect, inject_send\nfrom aggregate import checks_pass"),
                ('sock = socket.create_connection(("127.0.0.1", port), timeout=HTTP_TIMEOUT)',
                 f'sock = inject_connect(kind, {phase!r}, {kind!r}, ("127.0.0.1", port), timeout=HTTP_TIMEOUT)'),
                ("sock.sendall(payload)", f"inject_send(sock, kind, {phase!r}, {kind!r}, payload)"),
            ):
                assert source.count(old) == 1, old
                source = source.replace(old, new)
            driver.write_text(source)

            directory = root / case
            directory.mkdir()
            temp = directory / "tmp"
            temp.mkdir()
            out = directory / "out"
            code = "39eff7d5c8fab92c186e4884a10d2662f82d7058"
            env = dict(PGBIN=str(pgbin), PYTHON=str(python), TMPDIR=str(temp), CODE=code)
            cmd = [str(runner / "run.sh"), str(out), scenario]
            print(shlex.join([*(f"{k}={v}" for k, v in env.items()), *cmd]), flush=True)
            done = subprocess.run(cmd, env={**os.environ, **env}, text=True, capture_output=True)
            path = out / f"{scenario}.json"
            print(f"{case}: exit={done.returncode}, JSON={path}", flush=True)
            print(done.stdout + done.stderr, end="", flush=True)
            assert done.returncode == 1 and not list(temp.glob("photo-cap.*"))
            if baseline:
                assert "TypeError" in done.stderr and 'r["t_ms"] - offset_ms' in done.stderr
                assert not path.exists()
                print("baseline: missing t_ms aborted aggregation before JSON", flush=True)
                continue

            assert f"scenario acceptance failed: {scenario}. Raw result: {path}" in done.stderr
            assert "Traceback" not in done.stderr
            result = json.loads(path.read_text())
            raw = result["raw"]
            photos = [dict(zip(raw["photo_fields"], p)) for p in raw["photos"]]
            requests = [dict(zip(raw["request_fields"], r)) for r in raw["requests"]]
            target = next(p for p in photos if p["interruption"] == kind)
            for field in ("t_ms", "upload_ms", "active_ms", "requests", "connections",
                          "rejected_429", "resume_probe_429"):
                assert math.isfinite(target[field]), (field, target)
            assert result["resume"][kind]["offset_as_expected"] == result["resume"][kind]["photos"] - 1
            if phase == "unexpected":
                assert result["completed"] == 23 and not target["complete"]
                assert target["resume_offset"] is None and "RuntimeError" in target["error"]
                print(f"fallback: {target['error']}, t_ms={target['t_ms']}, requests={target['requests']}", flush=True)
            else:
                assert result["completed"] == result["checks"]["download_sha256_match"] == 24
                assert not result["failed"] and target["complete"] is True
                assert target["expected_offsets"] == [] and target["resume_complete"] is False
                attempt, = [r for r in requests if r["photo"] == target["photo"] and r["kind"] == "x:" + kind]
                error = "ConnectionRefusedError" if phase == "connect" else "BrokenPipeError"
                message = "injected connection refusal" if phase == "connect" else "injected send failure"
                assert attempt["status"] == -1 and attempt["code"].startswith(phase + ":" + error)
                assert message in attempt["code"] and target["resume_offset"] == attempt["offset"]
                assert any(r["photo"] == target["photo"] and r["kind"] in ("middle", "final")
                           and r["status"] == 200 and r["offset"] == attempt["offset"]
                           and r["t_ms"] > attempt["t_ms"] for r in requests)
                print(f"{kind}: {attempt['status']} {attempt['code']}; "
                      f"probe={target['resume_offset']}, retransmit=200, upload complete", flush=True)

            for script in ("summarize.py", "aggregate.py"):
                cmd = [str(python), str(harness / script), str(out)]
                print(shlex.join(cmd), flush=True)
                with (directory / script.replace(".py", ".md")).open("w") as report:
                    done = subprocess.run(cmd, stdout=report)
                print(f"{script}: exit={done.returncode}", flush=True)
                assert done.returncode == 0


if __name__ == "__main__":
    main()
