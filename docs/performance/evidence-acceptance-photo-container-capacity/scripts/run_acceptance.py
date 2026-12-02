#!/usr/bin/env python3
"""Isolated Linux container acceptance runner for photo upload capacity.

Runs on the Linux Docker host against an unmodified, pinned API image built
from the target commit and an independent postgres:17.4 container.

Every run allocates a unique run_id, tracks every container, network, and
explicit PostgreSQL data volume it creates, evaluates all acceptance criteria
into verdict.json before cleanup, verifies full resource reclamation into
cleanup.json, and exits non-zero on any acceptance, runtime, or cleanup failure.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import http.client
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

LABEL_RUN_ID = "qingshi.acceptance.run_id"
LABEL_INVOCATION_ID = "qingshi.acceptance.invocation_id"
LABEL_OWNER = "qingshi.acceptance.owner"
OWNER_VALUE = "photo-container-capacity"

PG_USER = "qingshi"
PG_PASS = "synthetic-photo-cap-isolated-pw-20261202"
PG_DIGEST = "postgres:17.4@sha256:304ab813518754228f9f792f79d6da36359b82d8ecf418096c636725f8c930ad"
TEMPLATE_DB = "photo_template"
MEM_LIMIT_BYTES = 512 * 1024 * 1024

CHUNK_BYTES = 192 * 1024
SEALED_OVERHEAD = 28
DEVICE = "acceptance-device"
GENERATION = 1
PASSWORD = "Synthetic-photo-bench-password-123"
PEPPER = "isolated-synthetic-photo-cap-pepper-20261202-0000"
CURRENT_AGREEMENTS = {
    "terms_version": "2026-11-26.1",
    "privacy_version": "2026-11-26.1",
}
HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION = "health-privacy-2026-11-27.2"
INTERRUPTIONS = ("stop", "abort_body", "close_after_send", "lost_reply", "lost_final")
RESUME_GAP = 0.2
KEEPALIVE_REUSE = 4.0
HTTP_TIMEOUT = 120
ALL_SCENARIOS = ("single-common", "single-nearcap", "burst-c4", "resume")


def sh(cmd, check=True, capture=True, timeout=180):
    return subprocess.run(
        cmd,
        check=check,
        capture_output=capture,
        text=True,
        timeout=timeout,
    )


def allocate_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def nearest_rank(values, q):
    if not values:
        return None
    ordered = sorted(values)
    return round(ordered[max(0, math.ceil(q * len(ordered)) - 1)], 2)


def spread(values):
    return {
        "n": len(values),
        "min": round(min(values), 2) if values else None,
        "p50": nearest_rank(values, 0.5),
        "p95": nearest_rank(values, 0.95),
        "max": nearest_rank(values, 1.0),
    }


def mib(num_bytes):
    if num_bytes is None:
        return None
    return round(num_bytes / (1024 * 1024), 2)


def read_text(path):
    try:
        return Path(path).read_text().strip()
    except OSError:
        return None


def parse_kv_file(path):
    txt = read_text(path)
    if txt is None:
        return None
    out = {}
    for line in txt.splitlines():
        parts = line.split()
        if len(parts) == 2:
            try:
                out[parts[0]] = int(parts[1])
            except ValueError:
                out[parts[0]] = parts[1]
    return out


def read_proc_mem(pid):
    if not pid or pid <= 0:
        return None
    txt = read_text(f"/proc/{pid}/status")
    if not txt:
        return None
    out = {}
    for line in txt.splitlines():
        for key in ("VmPeak", "VmSize", "VmHWM", "VmRSS", "RssAnon", "RssFile", "RssShmem", "Threads"):
            if line.startswith(key + ":"):
                parts = line.split()
                if len(parts) >= 2 and parts[1].isdigit():
                    val = int(parts[1])
                    if len(parts) >= 3 and parts[2] == "kB":
                        out[key + "_bytes"] = val * 1024
                    else:
                        out[key] = val
    return out


def cgroup_dir_for_container(cid):
    candidates = [
        f"/sys/fs/cgroup/system.slice/docker-{cid}.scope",
        f"/sys/fs/cgroup/docker/{cid}",
    ]
    for c in candidates:
        if os.path.isdir(c):
            return c
    return None


def read_cgroup_snapshot(cg_dir, pid=None):
    if not cg_dir or not os.path.isdir(cg_dir):
        return None
    cur = read_text(f"{cg_dir}/memory.current")
    stat = parse_kv_file(f"{cg_dir}/memory.stat") or {}
    events = parse_kv_file(f"{cg_dir}/memory.events") or {}
    events_local = parse_kv_file(f"{cg_dir}/memory.events.local") or {}
    pressure = read_text(f"{cg_dir}/memory.pressure")
    swap_cur = read_text(f"{cg_dir}/memory.swap.current")
    snap = {
        "wall": round(time.time(), 4),
        "mono_ns": time.monotonic_ns(),
        "memory_current": int(cur) if cur and cur.isdigit() else None,
        "memory_swap_current": int(swap_cur) if swap_cur and swap_cur.isdigit() else None,
        "stat": {
            k: stat.get(k)
            for k in (
                "anon",
                "file",
                "kernel_stack",
                "pagetables",
                "slab",
                "slab_reclaimable",
                "slab_unreclaimable",
                "sock",
                "shmem",
                "pgfault",
                "pgmajfault",
                "pgscan",
                "pgsteal",
            )
            if k in stat
        },
        "events": events,
        "events_local": events_local,
        "pressure": pressure,
    }
    if pid:
        snap["proc"] = read_proc_mem(pid)
    return snap


class RunContext:
    """Owns all Docker resources created by a single acceptance invocation."""

    def __init__(
        self,
        run_id: str,
        workdir: Path,
        out_dir: Path,
        image: str,
        api_port: int | None = None,
        invocation_id: str | None = None,
    ):
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,48}", run_id):
            raise ValueError(f"invalid run_id: {run_id}")
        self.run_id = run_id
        self.invocation_id = invocation_id or uuid4().hex
        self.workdir = workdir
        self.out_dir = out_dir
        self.image = image
        self.api_port = api_port if api_port else allocate_free_port()
        self.slug = f"qingshi-photo-cap-{run_id}"
        self.runtime_dir = workdir / "runs" / f"{run_id}-{self.invocation_id[:12]}"
        self.net_name = f"{self.slug}-net"
        self.net_id = None
        self.gateway = None
        self.pg_volume_name = f"{self.slug}-{self.invocation_id[:8]}-pgdata"
        self.pg_container_name = f"{self.slug}-db"
        self.pg_container_id = None
        self.tracked_containers = []  # [{"id": cid, "name": name}]
        self.tracked_networks = []    # [{"id": nid, "name": name}]
        self.tracked_volumes = []     # [{"name": vname}]
        self.removed_containers = set()

    def prepare_runtime_files(self):
        """Create per-invocation secrets/dispatch/recipes so concurrent runs never overwrite files."""
        (self.runtime_dir / "recipes").mkdir(parents=True, exist_ok=False)
        (self.runtime_dir / "secrets").mkdir(parents=True, exist_ok=False)
        (self.runtime_dir / "dispatch").mkdir(parents=True, exist_ok=False)
        hashes = {}
        for key_name in ("content.key", "health-content.key"):
            kp = self.runtime_dir / "secrets" / key_name
            raw = os.urandom(32)
            kp.write_bytes(raw)
            os.chown(kp, 10001, 10001)
            kp.chmod(0o400)
            hashes[f"secrets/{key_name}"] = hashlib.sha256(raw).hexdigest()
        ep = self.runtime_dir / "dispatch" / "epoch"
        ep_bytes = str(uuid4()).encode("utf-8")
        ep.write_bytes(ep_bytes)
        ep.chmod(0o444)
        hashes["dispatch/epoch"] = hashlib.sha256(ep_bytes).hexdigest()
        return {"runtime_dir": str(self.runtime_dir), "files_sha256": hashes}

    @property
    def label_args(self):
        return [
            "--label", f"{LABEL_RUN_ID}={self.run_id}",
            "--label", f"{LABEL_INVOCATION_ID}={self.invocation_id}",
            "--label", f"{LABEL_OWNER}={OWNER_VALUE}",
        ]

    def container_name(self, suffix):
        return f"{self.slug}-{suffix}"

    def create_network(self):
        nid = sh([
            "docker", "network", "create",
            "--driver", "bridge",
            *self.label_args,
            self.net_name,
        ]).stdout.strip()
        self.net_id = nid
        self.tracked_networks.append({"id": nid, "name": self.net_name})
        info = json.loads(sh(["docker", "network", "inspect", nid]).stdout)[0]
        configs = (info.get("IPAM") or {}).get("Config") or []
        gateway = configs[0].get("Gateway") if configs else None
        if not gateway:
            raise RuntimeError(f"failed to determine bridge gateway for network {nid}")
        self.gateway = gateway
        return {"id": nid, "name": self.net_name, "gateway": gateway, "subnet": configs[0].get("Subnet")}

    def create_pg_volume(self):
        if self._resource_exists("volume", self.pg_volume_name):
            raise RuntimeError(f"volume already exists: {self.pg_volume_name}")
        vname = sh([
            "docker", "volume", "create",
            *self.label_args,
            self.pg_volume_name,
        ]).stdout.strip()
        info = json.loads(sh(["docker", "volume", "inspect", vname]).stdout)[0]
        labels = info.get("Labels") or {}
        if labels.get(LABEL_INVOCATION_ID) != self.invocation_id:
            raise RuntimeError(f"volume {vname} ownership mismatch: labels={labels}")
        self.tracked_volumes.append({"name": vname})
        return vname

    def register_container(self, cid: str, name: str):
        self.tracked_containers.append({"id": cid, "name": name})

    def remove_container_now(self, cid: str):
        res = sh(["docker", "rm", "-f", cid], check=False)
        if res.returncode == 0:
            self.removed_containers.add(cid)
        return res

    def _resource_exists(self, kind: str, ident: str):
        res = sh(["docker", kind, "inspect", ident], check=False)
        return res.returncode == 0

    def _labeled_ids(self, kind: str):
        flt = f"label={LABEL_INVOCATION_ID}={self.invocation_id}"
        if kind == "container":
            cmd = ["docker", "ps", "-a", "--filter", flt, "-q", "--no-trunc"]
        elif kind == "network":
            cmd = ["docker", "network", "ls", "--filter", flt, "-q", "--no-trunc"]
        elif kind == "volume":
            cmd = ["docker", "volume", "ls", "--filter", flt, "-q"]
        else:
            raise ValueError(kind)
        res = sh(cmd, check=False)
        if res.returncode != 0:
            return None, (res.stderr or res.stdout).strip()
        return [line.strip() for line in res.stdout.splitlines() if line.strip()], None

    def cleanup(self):
        actions = []
        errors = []

        # 1. Remove tracked containers by exact ID, plus any container carrying this run's unique label.
        seen_cids = set()
        for entry in reversed(self.tracked_containers):
            cid = entry["id"]
            seen_cids.add(cid)
            if cid in self.removed_containers and not self._resource_exists("container", cid):
                continue
            res = sh(["docker", "rm", "-f", cid], check=False)
            actions.append({"kind": "container", "id": cid, "name": entry["name"], "exit": res.returncode, "stderr": res.stderr.strip()})
            if res.returncode != 0 and self._resource_exists("container", cid):
                errors.append({"kind": "container", "id": cid, "name": entry["name"], "error": (res.stderr or res.stdout).strip()})

        labeled_cids, err = self._labeled_ids("container")
        if err:
            errors.append({"kind": "container_label_query", "error": err})
        else:
            for cid in labeled_cids:
                if cid in seen_cids:
                    continue
                res = sh(["docker", "rm", "-f", cid], check=False)
                actions.append({"kind": "container_by_label", "id": cid, "exit": res.returncode, "stderr": res.stderr.strip()})
                if res.returncode != 0 and self._resource_exists("container", cid):
                    errors.append({"kind": "container_by_label", "id": cid, "error": (res.stderr or res.stdout).strip()})

        # 2. Remove tracked networks by exact ID.
        for entry in reversed(self.tracked_networks):
            nid = entry["id"]
            if not self._resource_exists("network", nid):
                continue
            res = sh(["docker", "network", "rm", nid], check=False)
            actions.append({"kind": "network", "id": nid, "name": entry["name"], "exit": res.returncode, "stderr": res.stderr.strip()})
            if res.returncode != 0 and self._resource_exists("network", nid):
                errors.append({"kind": "network", "id": nid, "name": entry["name"], "error": (res.stderr or res.stdout).strip()})

        # 3. Remove tracked explicit PostgreSQL volumes by exact name.
        for entry in reversed(self.tracked_volumes):
            vname = entry["name"]
            if not self._resource_exists("volume", vname):
                continue
            res = sh(["docker", "volume", "rm", vname], check=False)
            actions.append({"kind": "volume", "name": vname, "exit": res.returncode, "stderr": res.stderr.strip()})
            if res.returncode != 0 and self._resource_exists("volume", vname):
                errors.append({"kind": "volume", "name": vname, "error": (res.stderr or res.stdout).strip()})

        # 4. Remove ONLY this invocation's isolated runtime directory.
        runtime_dir_removed = True
        if self.runtime_dir.exists():
            try:
                shutil.rmtree(self.runtime_dir)
                actions.append({"kind": "runtime_dir", "path": str(self.runtime_dir), "exit": 0, "stderr": ""})
            except OSError as exc:
                runtime_dir_removed = False
                errors.append({"kind": "runtime_dir", "path": str(self.runtime_dir), "error": str(exc)})
        if self.runtime_dir.exists():
            runtime_dir_removed = False
            errors.append({"kind": "verify_runtime_dir_remaining", "path": str(self.runtime_dir)})

        # 5. Post-cleanup verification of tracked resources and unique invocation_id label.
        remaining_containers = [e for e in self.tracked_containers if self._resource_exists("container", e["id"])]
        remaining_networks = [e for e in self.tracked_networks if self._resource_exists("network", e["id"])]
        remaining_volumes = [e for e in self.tracked_volumes if self._resource_exists("volume", e["name"])]

        lbl_c, err_c = self._labeled_ids("container")
        lbl_n, err_n = self._labeled_ids("network")
        lbl_v, err_v = self._labeled_ids("volume")
        for kind, err_msg in (("container", err_c), ("network", err_n), ("volume", err_v)):
            if err_msg:
                errors.append({"kind": f"verify_{kind}_label", "error": err_msg})

        if remaining_containers or (lbl_c or []):
            errors.append({
                "kind": "verify_containers_remaining",
                "tracked": remaining_containers,
                "labeled": lbl_c,
            })
        if remaining_networks or (lbl_n or []):
            errors.append({
                "kind": "verify_networks_remaining",
                "tracked": remaining_networks,
                "labeled": lbl_n,
            })
        if remaining_volumes or (lbl_v or []):
            errors.append({
                "kind": "verify_volumes_remaining",
                "tracked": remaining_volumes,
                "labeled": lbl_v,
            })

        report = {
            "run_id": self.run_id,
            "invocation_id": self.invocation_id,
            "out_dir": str(self.out_dir),
            "runtime_dir": str(self.runtime_dir),
            "runtime_dir_removed": runtime_dir_removed,
            "ownership_label": f"{LABEL_INVOCATION_ID}={self.invocation_id}",
            "run_label": f"{LABEL_RUN_ID}={self.run_id}",
            "tracked": {
                "containers": self.tracked_containers,
                "networks": self.tracked_networks,
                "volumes": self.tracked_volumes,
            },
            "actions": actions,
            "verification": {
                "remaining_tracked_containers": remaining_containers,
                "remaining_tracked_networks": remaining_networks,
                "remaining_tracked_volumes": remaining_volumes,
                "remaining_labeled_containers": lbl_c,
                "remaining_labeled_networks": lbl_n,
                "remaining_labeled_volumes": lbl_v,
            },
            "errors": errors,
            "ok": len(errors) == 0,
        }
        (self.out_dir / "cleanup.json").write_text(json.dumps(report, indent=2) + "\n")
        if not report["ok"]:
            print(
                f"CLEANUP FAILED for run_id={self.run_id} invocation_id={self.invocation_id}: "
                + json.dumps({"verification": report["verification"], "errors": errors}, ensure_ascii=False),
                file=sys.stderr,
                flush=True,
            )
        return report


class CgroupSampler(threading.Thread):
    """High-frequency (2 ms) cgroup v2 sampler."""

    def __init__(self, cg_dir, pid, interval=0.002):
        super().__init__(daemon=True)
        self.cg_dir = cg_dir
        self.pid = pid
        self.interval = interval
        self.stop_event = threading.Event()
        self.lock = threading.Lock()
        self.samples = []
        self.peak_bytes = 0
        self.peak_snapshot = None
        self.last_snapshot = None
        self.read_errors = 0

    def reset_window(self):
        with self.lock:
            self.samples.clear()
            self.peak_bytes = 0
            self.peak_snapshot = None

    def window_summary(self):
        with self.lock:
            samples = list(self.samples)
            peak_bytes = self.peak_bytes
            peak_snap = self.peak_snapshot
            last_snap = self.last_snapshot
        return {
            "clock": "CLOCK_MONOTONIC_ns",
            "sample_count": len(samples),
            "peak_memory_current_bytes": peak_bytes,
            "peak_memory_current_mib": mib(peak_bytes),
            "first_sample_mono_ns": samples[0][0] if samples else None,
            "last_sample_mono_ns": samples[-1][0] if samples else None,
            "peak_snapshot": peak_snap,
            "last_snapshot": last_snap,
            "tail_samples": [[m, w, v] for m, w, v in samples[-50:]],
        }

    def overlap_summary(self, ov_start_mono_ns: int, ov_end_mono_ns: int):
        with self.lock:
            in_win = [
                (m, v)
                for m, _, v in self.samples
                if ov_start_mono_ns <= m <= ov_end_mono_ns and v > 0
            ]
        peak_b = max((v for _, v in in_win), default=None)
        return {
            "clock": "CLOCK_MONOTONIC_ns",
            "overlap_start_mono_ns": ov_start_mono_ns,
            "overlap_end_mono_ns": ov_end_mono_ns,
            "sample_count": len(in_win),
            "peak_memory_current_bytes": peak_b,
            "peak_memory_current_mib": mib(peak_b),
            "first_sample_mono_ns": in_win[0][0] if in_win else None,
            "last_sample_mono_ns": in_win[-1][0] if in_win else None,
            "samples": [[m, v] for m, v in in_win],
        }

    def run(self):
        tick = 0
        cur_path = f"{self.cg_dir}/memory.current"
        ev_path = f"{self.cg_dir}/memory.events"
        while not self.stop_event.is_set():
            try:
                mono_ns = time.monotonic_ns()
                raw = Path(cur_path).read_text().strip()
                val = int(raw)
                evs = parse_kv_file(ev_path) or {}
                now = round(time.time(), 4)
                prev_evs = (self.last_snapshot or {}).get("events") or {}
                ev_changed = evs != prev_evs
                need_full = (val > self.peak_bytes) or ev_changed or (tick % 10 == 0)
                snap = read_cgroup_snapshot(self.cg_dir, self.pid) if need_full else None
                with self.lock:
                    self.samples.append((mono_ns, now, val))
                    if len(self.samples) > 30000:
                        self.samples = self.samples[-15000:]
                    if snap is not None:
                        self.last_snapshot = snap
                    if val > self.peak_bytes:
                        self.peak_bytes = val
                        self.peak_snapshot = snap or read_cgroup_snapshot(self.cg_dir, self.pid)
            except OSError:
                self.read_errors += 1
                if self.read_errors >= 5:
                    break
            tick += 1
            time.sleep(self.interval)

    def stop(self):
        self.stop_event.set()
        self.join(3)


class Http:
    def __init__(self, port):
        self.port = port
        self.conn = None
        self.idle_since = 0.0
        self.opened = 0

    def connection(self):
        if self.conn is not None and time.monotonic() - self.idle_since > KEEPALIVE_REUSE:
            self.close()
        if self.conn is None:
            self.conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=HTTP_TIMEOUT)
            self.conn.connect()
            self.conn.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.opened += 1
        return self.conn

    def call(self, method, path, body=None, headers=()):
        conn = self.connection()
        try:
            conn.request(method, path, body=body, headers=dict(headers))
            resp = conn.getresponse()
            data = resp.read()
        except Exception:
            self.close()
            raise
        self.idle_since = time.monotonic()
        if resp.will_close:
            self.close()
        return resp.status, data, resp.getheader("Retry-After")

    def json(self, path, payload, headers=(), method="POST"):
        body = None if payload is None else json.dumps(payload).encode()
        hdrs = dict(headers)
        if body is not None:
            hdrs["Content-Type"] = "application/json"
        status, data, retry_after = self.call(method, path, body, hdrs)
        return status, json.loads(data) if data else None, retry_after

    def close(self):
        if self.conn is not None:
            try:
                self.conn.close()
            except Exception:
                pass
            self.conn = None


def raw_http_request(path, body, headers):
    head = [
        f"POST {path} HTTP/1.1",
        "Host: 127.0.0.1",
        f"Content-Length: {len(body)}",
        *(f"{k}: {v}" for k, v in headers.items()),
    ]
    return ("\r\n".join(head) + "\r\n\r\n").encode() + body


def interrupt_request(port, kind, payload):
    read_status = kind in ("lost_reply", "lost_final")
    stage = "connect"
    try:
        sock = socket.create_connection(("127.0.0.1", port), timeout=HTTP_TIMEOUT)
        with sock:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            stage = "send"
            if kind == "abort_body":
                head = payload.index(b"\r\n\r\n") + 4
                sock.sendall(payload[: head + (len(payload) - head) // 2])
            else:
                sock.sendall(payload)
            if read_status:
                stage = "read_status"
                with sock.makefile("rb", buffering=0) as reply:
                    line = reply.readline(4096)
                m = re.fullmatch(
                    rb"HTTP/1\.[01] ([1-5][0-9]{2}) [\t\x20-\x7e\x80-\xff]*\r\n", line
                )
                return (int(m[1]) if m else -1), None
    except OSError as exc:
        if not read_status:
            raise
        return -1, f"{stage}:{exc!r}"[:200]
    return 0, None


def error_code(status, data):
    if status < 400:
        return None
    try:
        return json.loads(data)["error"]["code"]
    except Exception:
        return "unparsed"


class Fixture:
    def __init__(self, root, name, meta):
        self.name = name
        self.data = (root / meta["file"]).read_bytes()
        assert hashlib.sha256(self.data).hexdigest() == meta["sha256"], name
        self.size = len(self.data)
        self.sha256 = meta["sha256"]
        self.chunks = [
            base64.b64encode(self.data[o : o + CHUNK_BYTES]).decode()
            for o in range(0, self.size, CHUNK_BYTES)
        ]
        self.meta = meta


class ApiContainer:
    def __init__(self, ctx: RunContext, db_name: str, suffix: str, probed: bool = True):
        self.ctx = ctx
        self.db_name = db_name
        self.name = ctx.container_name(suffix)
        self.port = ctx.api_port
        self.probed = probed
        self.cid = None
        self.pid = None
        self.cg_dir = None

    def start(self):
        db_url = f"postgresql+psycopg://{PG_USER}:{PG_PASS}@{self.ctx.pg_container_name}/{self.db_name}"
        cmd = [
            "docker", "run", "-d",
            "--name", self.name,
            *self.ctx.label_args,
            "--network", self.ctx.net_id,
            "-p", f"127.0.0.1:{self.port}:8000",
            "--memory", "512m",
            "--pids-limit", "128",
            "--read-only",
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges:true",
            "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
            "--restart", "no",
            "-e", "ENVIRONMENT=production",
            "-e", "SERVICE_ROLE=api",
            "-e", "AUTH_MODE=account",
            "-e", "PROVIDER=mock",
            "-e", "ALLOW_REAL_AI=false",
            "-e", "MOCK_MAIL_CAPTURE=false",
            "-e", "MOCK_AUTO_ALLOWANCE=true",
            "-e", f"AUTH_PEPPER={PEPPER}",
            "-e", f"DATABASE_URL={db_url}",
            "-e", "CONTENT_KEY_FILE=/run/secrets/ai-content.key",
            "-e", "HEALTH_CONTENT_KEY_FILE=/run/secrets/health-content.key",
            "-e", "DISPATCH_MARKER_FILE=/run/ai-dispatch/epoch",
            "-e", "PHOTO_DISK_PATH=/",
            "-e", "PHOTO_DISK_MIN_FREE_BYTES=10737418240",
            "-e", "PEER_BODY_CONCURRENCY=32",
            "-e", "PREAUTH_CONCURRENCY=32",
            "-e", "DB_POOL_SIZE=10",
            "-e", "DB_MAX_OVERFLOW=10",
            "-e", f"FORWARDED_ALLOW_IPS={self.ctx.gateway}",
            "-v", f"{self.ctx.runtime_dir}/secrets/content.key:/run/secrets/ai-content.key:ro",
            "-v", f"{self.ctx.runtime_dir}/secrets/health-content.key:/run/secrets/health-content.key:ro",
            "-v", f"{self.ctx.runtime_dir}/dispatch:/run/ai-dispatch:ro",
            "-v", f"{self.ctx.runtime_dir}/recipes:/run/recipes:ro",
        ]
        if self.probed:
            cmd += [
                "-e", "PYTHONPATH=/app",
                "-v", f"{self.ctx.workdir}/probe/serve_probe.py:/run/probe/serve_probe.py:ro",
                "--entrypoint", "python",
                self.ctx.image,
                "/run/probe/serve_probe.py",
            ]
        else:
            cmd += [
                "--entrypoint", "uvicorn",
                self.ctx.image,
                "app.main:create_app",
                "--factory",
                "--host", "0.0.0.0",
                "--no-access-log",
                "--proxy-headers",
                f"--forwarded-allow-ips={self.ctx.gateway}",
            ]
        self.cid = sh(cmd).stdout.strip()
        self.ctx.register_container(self.cid, self.name)
        self.wait_ready()
        info = self.inspect()
        self.pid = info["State"]["Pid"]
        self.cg_dir = cgroup_dir_for_container(self.cid)
        return info

    def wait_ready(self, timeout=30):
        deadline = time.monotonic() + timeout
        client = Http(self.port)
        while time.monotonic() < deadline:
            info = self.inspect()
            if not info["State"]["Running"]:
                logs = self.logs()
                raise RuntimeError(f"Container {self.name} ({self.cid}) exited early: {info['State']}\n{logs}")
            try:
                status, _, _ = client.call("GET", "/health/ready")
                if status == 200:
                    client.close()
                    return
            except OSError:
                pass
            time.sleep(0.1)
        raise RuntimeError(f"Container {self.name} ({self.cid}) did not become ready in {timeout}s")

    def inspect(self):
        return json.loads(sh(["docker", "inspect", self.cid]).stdout)[0]

    def limits_report(self):
        info = self.inspect()
        hc = info["HostConfig"]
        cg_limits = {}
        if self.cg_dir:
            for fname in ("memory.max", "memory.swap.max", "memory.high", "pids.max", "cpu.max"):
                cg_limits[fname] = read_text(f"{self.cg_dir}/{fname}")
        return {
            "container_id": self.cid,
            "image": info["Config"]["Image"],
            "image_id": info["Image"],
            "entrypoint": info["Config"]["Entrypoint"],
            "cmd": info["Config"]["Cmd"],
            "host_config": {
                "Memory": hc["Memory"],
                "MemorySwap": hc["MemorySwap"],
                "PidsLimit": hc["PidsLimit"],
                "ReadonlyRootfs": hc["ReadonlyRootfs"],
                "CapDrop": hc["CapDrop"],
                "SecurityOpt": hc["SecurityOpt"],
                "Tmpfs": hc["Tmpfs"],
                "RestartPolicy": hc["RestartPolicy"],
            },
            "cgroup_dir": self.cg_dir,
            "cgroup_limits": cg_limits,
        }

    def state_report(self):
        info = self.inspect()
        st = info["State"]
        return {
            "Status": st["Status"],
            "Running": st["Running"],
            "OOMKilled": st["OOMKilled"],
            "ExitCode": st["ExitCode"],
            "Error": st["Error"],
            "Pid": st["Pid"],
            "StartedAt": st["StartedAt"],
            "FinishedAt": st["FinishedAt"],
            "RestartCount": info["RestartCount"],
        }

    def logs(self):
        res = sh(["docker", "logs", self.cid], check=False)
        return (res.stdout or "") + (res.stderr or "")

    def probe_events(self):
        events = []
        non_probe_errors = []
        for line in self.logs().splitlines():
            if line.startswith("PROBE "):
                try:
                    events.append(json.loads(line[6:]))
                except ValueError:
                    pass
            elif any(tok in line for tok in ("Traceback", "ERROR", '"level": "error"')):
                non_probe_errors.append(line[:240])
        return events, non_probe_errors

    def stop_and_remove(self):
        if self.cid:
            self.ctx.remove_container_now(self.cid)


def pg_sql(ctx: RunContext, db_name: str, sql: str, tuples_only: bool = True):
    cmd = ["docker", "exec", ctx.pg_container_id, "psql", "-U", PG_USER, "-d", db_name, "-v", "ON_ERROR_STOP=1"]
    if tuples_only:
        cmd += ["-At", "-F", "\t"]
    cmd += ["-c", sql]
    return sh(cmd).stdout.strip()


def create_db_from_template(ctx: RunContext, db_name: str):
    pg_sql(ctx, "postgres", f'DROP DATABASE IF EXISTS "{db_name}" WITH (FORCE);')
    pg_sql(ctx, "postgres", f'CREATE DATABASE "{db_name}" TEMPLATE "{TEMPLATE_DB}";')


def run_quota_check(ctx: RunContext, db_name: str):
    db_url = f"postgresql+psycopg://{PG_USER}:{PG_PASS}@{ctx.pg_container_name}/{db_name}"
    cmd = [
        "docker", "run", "--rm",
        *ctx.label_args,
        "--network", ctx.net_id,
        "-e", "PYTHONPATH=/app",
        "-e", "ENVIRONMENT=test",
        "-e", "PROVIDER=mock",
        "-e", f"AUTH_PEPPER={PEPPER}",
        "-e", f"DATABASE_URL={db_url}",
        "--entrypoint", "python",
        ctx.image,
        "ops/photo_quota_check.py",
    ]
    res = sh(cmd, check=False)
    return {"exit": res.returncode, "output": (res.stdout + res.stderr).strip()}


def setup_accounts(port, plan):
    client = Http(port)
    accounts = {}
    for index, photos in sorted(plan.items()):
        setup_hdr = {"X-Forwarded-For": f"198.19.{index // 250}.{index % 250 + 1}"}
        status, body, _ = client.json(
            "/v1/auth/register",
            {
                "email": f"photo-cap-{index}-{uuid4().hex[:8]}@example.com",
                "password": PASSWORD,
                "agreements": CURRENT_AGREEMENTS,
            },
            setup_hdr,
        )
        assert status == 201, (status, body)
        auth = {**setup_hdr, "Authorization": "Bearer " + body["access_token"]}
        status, body, _ = client.json(
            "/v1/sync/consent",
            {"device_id": DEVICE, "privacy_version": HEALTH_AND_PHOTO_SYNC_CONSENT_VERSION},
            auth,
        )
        assert status == 200, (status, body)
        status, body, _ = client.json("/v1/sync/consent", None, auth, method="GET")
        assert status == 200 and body["photo_receipt"], (status, body)
        receipt = body["photo_receipt"]
        for start in range(0, len(photos), 100):
            operations = [
                {
                    "operation_id": str(uuid4()),
                    "entity_type": "meal",
                    "entity_id": p["meal_id"],
                    "base_revision": 0,
                    "schema_version": 1,
                    "deleted": False,
                    "payload": {
                        "photos": [
                            {
                                "id": p["photo_id"],
                                "meal_id": p["meal_id"],
                                "sha256": p["sha256"],
                                "byte_size": p["byte_size"],
                                "status": "local_saved",
                            }
                        ],
                        "foods": [{"name": "synthetic"}],
                    },
                }
                for p in photos[start : start + 100]
            ]
            status, body, _ = client.json(
                "/v1/sync/push",
                {
                    "device_id": DEVICE,
                    "batch_id": str(uuid4()),
                    "generation": GENERATION,
                    "operations": operations,
                },
                auth,
            )
            assert status == 200, (status, body)
            assert all(r["status"] == "accepted" for r in body["results"]), body
        accounts[index] = {
            "authorization": auth["Authorization"],
            "receipt": receipt,
            "egress": f"198.18.{index // 250}.{index % 250 + 1}",
        }
    client.close()
    return accounts


def upload_headers(account):
    return {
        "Authorization": account["authorization"],
        "X-Forwarded-For": account["egress"],
        "Content-Type": "application/json",
    }


def upload_body(account, photo, offset, data):
    return json.dumps(
        {
            "device_id": DEVICE,
            "generation": GENERATION,
            "meal_id": photo["meal_id"],
            "photo_id": photo["photo_id"],
            "sha256": photo["sha256"],
            "byte_size": photo["byte_size"],
            "offset": offset,
            "data": data,
            "consent_receipt": account["receipt"],
        }
    ).encode()


def upload_one_photo(port, account, fixture, photo, interruption=None):
    client = Http(port)
    headers = upload_headers(account)
    size = fixture.size
    chunks = fixture.chunks
    plan = None
    if interruption is not None:
        idx = len(chunks) - 1 if interruption == "lost_final" else len(chunks) // 2
        plan = {"kind": interruption, "offset": idx * CHUNK_BYTES}
    t_start = time.perf_counter()
    data_offset = None
    awaiting = None
    gaps = 0.0
    final_ms = None
    final_status = None
    statuses = Counter()
    reqs = 0
    resume_offset = None
    resume_complete = None
    expected_offsets = None
    error = None
    complete = False
    try:
        while True:
            offset = 0 if data_offset is None else data_offset
            data = "" if data_offset is None else chunks[offset // CHUNK_BYTES]
            is_final = data_offset is not None and (offset + CHUNK_BYTES >= size)
            body = upload_body(account, photo, offset, data)
            if plan and data_offset == plan["offset"] and "done" not in plan:
                plan["done"] = True
                status = 0
                if plan["kind"] != "stop":
                    reqs += 1
                    payload = raw_http_request("/v1/sync/photos/upload", body, headers)
                    status, _ = interrupt_request(port, plan["kind"], payload)
                    statuses[f"x:{plan['kind']}:{status}"] += 1
                advanced = offset + min(CHUNK_BYTES, size - offset)
                awaiting = {
                    "stop": [offset],
                    "abort_body": [offset],
                    "close_after_send": [offset, advanced],
                    "lost_reply": [offset + CHUNK_BYTES] if status == 200 else [],
                    "lost_final": [size] if status == 200 else [],
                }[plan["kind"]]
                expected_offsets = awaiting
                client.close()
                time.sleep(RESUME_GAP)
                gaps += RESUME_GAP
                data_offset = None
                continue
            t0 = time.perf_counter()
            try:
                status, raw, retry_after = client.call("POST", "/v1/sync/photos/upload", body, headers)
            except Exception as exc:
                ms = round((time.perf_counter() - t0) * 1000, 2)
                reqs += 1
                statuses["exception"] += 1
                if is_final:
                    final_ms = ms
                    final_status = -1
                error = f"exception:{type(exc).__name__}:{exc}"[:200]
                break
            ms = round((time.perf_counter() - t0) * 1000, 2)
            reqs += 1
            statuses[str(status)] += 1
            if is_final:
                final_ms = ms
                final_status = status
            if status != 200:
                code = error_code(status, raw)
                if status == 429:
                    time.sleep(int(retry_after or 5))
                    data_offset = None
                    continue
                error = f"{status}:{code}"
                break
            reply = json.loads(raw)
            if awaiting is not None and data_offset is None:
                resume_offset = reply["offset"]
                resume_complete = reply["complete"]
                awaiting = None
            if (
                reply["sha256"] != photo["sha256"]
                or reply["byte_size"] != size
                or reply["offset"] > size
                or reply["offset"] < offset
                or (data and reply["offset"] == offset)
            ):
                error = "reply_invalid"
                break
            if reply["complete"] is True and reply["offset"] == size:
                complete = True
                break
            if reply["offset"] >= size or reply["offset"] % CHUNK_BYTES:
                error = "offset_invalid"
                break
            data_offset = reply["offset"]
    finally:
        client.close()
    total_ms = round((time.perf_counter() - t_start - gaps) * 1000, 2)
    return {
        "photo_id": photo["photo_id"],
        "fixture": fixture.name,
        "complete": complete,
        "error": error,
        "upload_ms": total_ms,
        "final_chunk_ms": final_ms,
        "final_chunk_status": final_status,
        "requests": reqs,
        "statuses": dict(statuses),
        "interruption": interruption,
        "expected_offsets": expected_offsets,
        "resume_offset": resume_offset,
        "resume_complete": resume_complete,
        "resume_offset_ok": (
            resume_offset in expected_offsets
            and (interruption != "lost_final" or resume_complete is True)
        ) if interruption else None,
    }


def download_and_verify(port, fixtures_by_name, accounts, photos):
    by_account = defaultdict(list)
    for p in photos:
        by_account[p["account"]].append(p)

    def restore(index):
        account = accounts[index]
        client = Http(port)
        headers = {
            "Authorization": account["authorization"],
            "X-Forwarded-For": account["egress"],
        }
        digests = {}
        confirmed = set()
        for p in by_account[index]:
            ref = {k: p[k] for k in ("meal_id", "photo_id", "sha256", "byte_size")}
            ref.update(device_id=DEVICE, generation=GENERATION)
            digest, offset = hashlib.sha256(), 0
            while offset < p["byte_size"]:
                status, body, retry_after = client.json(
                    "/v1/sync/photos/download", {**ref, "offset": offset}, headers
                )
                if status == 429:
                    time.sleep(int(retry_after or 5))
                    continue
                if status != 200:
                    digests[p["photo_id"]] = f"error:{status}"
                    break
                digest.update(base64.b64decode(body["data"]))
                offset = body["offset"]
            else:
                digests[p["photo_id"]] = digest.hexdigest()
        refs = [
            {
                **{k: p[k] for k in ("meal_id", "photo_id", "sha256", "byte_size")},
                "device_id": DEVICE,
                "generation": GENERATION,
            }
            for p in by_account[index]
        ]
        for start in range(0, len(refs), 25):
            while True:
                status, body, retry_after = client.json(
                    "/v1/sync/photos/verify", refs[start : start + 25], headers
                )
                if status != 429:
                    break
                time.sleep(int(retry_after or 5))
            if status == 200:
                confirmed.update(body["confirmed"])
        client.close()
        return digests, confirmed

    digests, confirmed = {}, set()
    with ThreadPoolExecutor(max_workers=4) as pool:
        for d, c in pool.map(restore, sorted(by_account)):
            digests.update(d)
            confirmed.update(c)
    return {
        "photos": len(photos),
        "download_sha256_match": sum(
            digests.get(p["photo_id"]) == fixtures_by_name[p["fixture"]].sha256 for p in photos
        ),
        "verify_confirmed": sum(p["photo_id"] in confirmed for p in photos),
    }


def database_checks(ctx: RunContext, db_name: str):
    rows_raw = pg_sql(
        ctx,
        db_name,
        f"""
        SELECT b.photo_id, b.sha256, b.byte_size, b.received, b.deleted,
               (b.verified_at IS NOT NULL)::int, count(c."offset"),
               coalesce(sum(length(c.content)), 0),
               coalesce(bool_and(mod(c."offset", {CHUNK_BYTES}) = 0), true)::int
        FROM meal_photo_backups b
        LEFT JOIN meal_photo_chunks c
          ON (c.user_id, c.meal_id, c.photo_id) = (b.user_id, b.meal_id, b.photo_id)
        GROUP BY b.user_id, b.meal_id, b.photo_id
        ORDER BY b.photo_id;
        """,
    )
    rows = []
    if rows_raw:
        for line in rows_raw.splitlines():
            p = line.split("\t")
            byte_size = int(p[2])
            expected_chunks = (byte_size + CHUNK_BYTES - 1) // CHUNK_BYTES
            rows.append(
                {
                    "photo_id": p[0],
                    "sha256": p[1],
                    "byte_size": byte_size,
                    "received": int(p[3]),
                    "deleted": p[4] == "t",
                    "verified": p[5] == "1",
                    "chunk_count": int(p[6]),
                    "expected_chunks": expected_chunks,
                    "sealed_bytes": int(p[7]),
                    "expected_sealed_bytes": byte_size + SEALED_OVERHEAD * expected_chunks,
                    "offsets_aligned": p[8] == "1",
                }
            )
    orphans = int(
        pg_sql(
            ctx,
            db_name,
            """
            SELECT count(*) FROM meal_photo_chunks c WHERE NOT EXISTS (
              SELECT 1 FROM meal_photo_backups b
              WHERE (b.user_id, b.meal_id, b.photo_id) = (c.user_id, c.meal_id, c.photo_id)
            );
            """,
        )
    )
    site_raw = pg_sql(
        ctx,
        db_name,
        "SELECT object_count, byte_size, pending_bytes FROM photo_quotas WHERE scope='site' AND scope_id='';",
    )
    site = [int(x) for x in site_raw.split("\t")] if site_raw else None
    mismatch = int(
        pg_sql(
            ctx,
            db_name,
            """
            WITH expected AS (
              SELECT 'user'::text AS scope, user_id::text AS scope_id,
                     COUNT(*)::bigint AS oc, SUM(byte_size)::bigint AS bs,
                     SUM(byte_size - received)::bigint AS pb
              FROM meal_photo_backups WHERE deleted = false GROUP BY user_id
              UNION ALL
              SELECT 'site'::text, ''::text,
                     COUNT(*)::bigint, COALESCE(SUM(byte_size), 0)::bigint,
                     COALESCE(SUM(byte_size - received), 0)::bigint
              FROM meal_photo_backups WHERE deleted = false
            ),
            actual AS (
              SELECT scope, scope_id, object_count AS oc, byte_size AS bs, pending_bytes AS pb
              FROM photo_quotas
              WHERE scope <> 'user' OR object_count <> 0 OR byte_size <> 0 OR pending_bytes <> 0
            )
            SELECT count(*) FROM (
              (SELECT * FROM expected EXCEPT SELECT * FROM actual)
              UNION ALL
              (SELECT * FROM actual EXCEPT SELECT * FROM expected)
            ) diff;
            """,
        )
    )
    complete_laid_out = sum(
        1
        for r in rows
        if not r["deleted"]
        and r["verified"]
        and r["received"] == r["byte_size"]
        and r["chunk_count"] == r["expected_chunks"]
        and r["sealed_bytes"] == r["expected_sealed_bytes"]
        and r["offsets_aligned"]
    )
    unverified_rows = [r for r in rows if not r["verified"] or r["received"] != r["byte_size"]]
    return {
        "backup_rows": len(rows),
        "rows_complete_and_laid_out": complete_laid_out,
        "unverified_or_partial_rows": unverified_rows,
        "orphan_chunks": orphans,
        "quota_counters_match_rows": mismatch == 0,
        "quota_site": site,
    }


def analyze_validate_events(events_in_window):
    enters = [e for e in events_in_window if e["event"] == "validate_jpeg_enter"]
    exits = [e for e in events_in_window if e["event"] == "validate_jpeg_exit"]
    max_active_enter = max((e["active_at_enter"] for e in enters), default=0)
    max_active_during = max((e["max_active_during"] for e in exits), default=max_active_enter)
    max_concurrent = max(max_active_enter, max_active_during)
    four_way_overlap_ms = None
    if len(exits) == 4:
        overlap_ns = min(e["exit_mono_ns"] for e in exits) - max(e["enter_mono_ns"] for e in exits)
        four_way_overlap_ms = round(overlap_ns / 1e6, 3)
    confirmed_4 = (
        len(enters) == 4
        and len(exits) == 4
        and max_concurrent == 4
        and four_way_overlap_ms is not None
        and four_way_overlap_ms > 0
        and all(e["ok"] for e in exits)
    )
    return {
        "enter_count": len(enters),
        "exit_count": len(exits),
        "max_concurrent_validate_jpeg": max_concurrent,
        "four_way_overlap_ms": four_way_overlap_ms,
        "confirmed_4_way_overlap": confirmed_4,
        "validate_durations_ms": [e["duration_ms"] for e in exits],
        "enters": enters,
        "exits": exits,
    }


def capture_dmesg_oom():
    res = sh(["dmesg", "-T"], check=False)
    lines = [
        line
        for line in res.stdout.splitlines()
        if any(tok in line.lower() for tok in ("oom", "killed process", "out of memory", "memory cgroup"))
    ]
    return lines[-30:]


def run_single_scenario(ctx: RunContext, fixtures: dict, size_name: str, count: int = 5):
    name = f"single-{size_name}-c1"
    db_name = f"photo_{name.replace('-', '_')}"
    fixture = fixtures[size_name]
    print(f"\n=== Running {name} ({count} measured + 1 warmup) ===", flush=True)
    create_db_from_template(ctx, db_name)

    def make_photo(acct):
        return {
            "account": acct,
            "fixture": size_name,
            "meal_id": str(uuid4()),
            "photo_id": str(uuid4()),
            "sha256": fixture.sha256,
            "byte_size": fixture.size,
        }

    warm_photo = make_photo(1)
    measured_photos = [make_photo(0) for _ in range(count)]
    plan = {0: measured_photos, 1: [warm_photo]}

    setup_api = ApiContainer(ctx, db_name, f"setup-{name}", probed=False)
    try:
        setup_api.start()
        accounts = setup_accounts(ctx.api_port, plan)
    finally:
        setup_api.stop_and_remove()

    api = ApiContainer(ctx, db_name, f"api-{name}", probed=True)
    sampler = None
    try:
        api.start()
        limits = api.limits_report()
        ready_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
        sampler = CgroupSampler(api.cg_dir, api.pid, interval=0.002)
        sampler.start()

        warm_res = upload_one_photo(ctx.api_port, accounts[1], fixture, warm_photo)
        after_warm_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
        sampler.reset_window()
        before_events, _ = api.probe_events()
        before_seq = max((e.get("seq", 0) for e in before_events), default=0)

        results = [upload_one_photo(ctx.api_port, accounts[0], fixture, p) for p in measured_photos]

        after_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
        mem_win = sampler.window_summary()
        sampler.stop()
        sampler = None
        all_events, stderr_errors = api.probe_events()
        win_events = [e for e in all_events if e.get("seq", 0) > before_seq]
        eff_cfg = next((e for e in all_events if e["event"] == "effective_config"), None)
        state = api.state_report()

        verify = download_and_verify(ctx.api_port, fixtures, accounts, [warm_photo, *measured_photos])
        db_chk = database_checks(ctx, db_name)
        quota_chk = run_quota_check(ctx, db_name)
    finally:
        if sampler is not None:
            sampler.stop()
        api.stop_and_remove()

    val_summary = analyze_validate_events(win_events)
    out = {
        "scenario": name,
        "fixture": fixture.meta,
        "container_limits": limits,
        "effective_config": eff_cfg,
        "container_state_after": state,
        "memory_ready": ready_snap,
        "memory_after_warmup": after_warm_snap,
        "memory_after_window": after_snap,
        "memory_window": mem_win,
        "warmup": warm_res,
        "photos": results,
        "final_chunk_ms": spread([r["final_chunk_ms"] for r in results if r["final_chunk_ms"] is not None]),
        "upload_ms": spread([r["upload_ms"] for r in results]),
        "validate_jpeg": val_summary,
        "download_verify": verify,
        "database_checks": db_chk,
        "quota_tool": quota_chk,
        "stderr_errors": stderr_errors,
    }
    print(
        f"  {name}: ok={sum(r['complete'] for r in results)}/{count} "
        f"cgroup_sampled_peak={mem_win['peak_memory_current_mib']} MiB "
        f"final_p50={out['final_chunk_ms']['p50']} ms "
        f"oom={state['OOMKilled']} quota_exit={quota_chk['exit']}",
        flush=True,
    )
    return out


def run_burst_c4_scenario(ctx: RunContext, fixtures: dict, run_label: str, rounds: int = 8):
    name = f"burst-nearcap-c4-{run_label}"
    db_name = f"photo_{name.replace('-', '_')}"
    fixture = fixtures["nearcap"]
    print(f"\n=== Running {name} (4 accounts x {rounds} rounds, nearcap 8.34 MB) ===", flush=True)
    create_db_from_template(ctx, db_name)

    def make_photo(acct):
        return {
            "account": acct,
            "fixture": "nearcap",
            "meal_id": str(uuid4()),
            "photo_id": str(uuid4()),
            "sha256": fixture.sha256,
            "byte_size": fixture.size,
        }

    warm_photo = make_photo(4)
    round_photos = [[make_photo(acct) for acct in range(4)] for _ in range(rounds)]
    plan = {4: [warm_photo]}
    for acct in range(4):
        plan[acct] = [round_photos[r][acct] for r in range(rounds)]

    setup_api = ApiContainer(ctx, db_name, f"setup-{name}", probed=False)
    try:
        setup_api.start()
        accounts = setup_accounts(ctx.api_port, plan)
    finally:
        setup_api.stop_and_remove()

    api = ApiContainer(ctx, db_name, f"api-{name}", probed=True)
    sampler = None
    try:
        api.start()
        limits = api.limits_report()
        ready_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
        sampler = CgroupSampler(api.cg_dir, api.pid, interval=0.002)
        sampler.start()

        warm_res = upload_one_photo(ctx.api_port, accounts[4], fixture, warm_photo)
        after_warm_snap = read_cgroup_snapshot(api.cg_dir, api.pid)

        round_records = []
        container_died = False
        failure_scene = None
        completed_photos = [warm_photo] if warm_res["complete"] else []

        for r_idx in range(rounds):
            r_num = r_idx + 1
            photos = round_photos[r_idx]
            before_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
            prev_events, _ = api.probe_events()
            prev_seq = max((e.get("seq", 0) for e in prev_events), default=0)

            barrier = threading.Barrier(4)
            per_acct = [None] * 4

            def worker(acct_idx):
                acct = accounts[acct_idx]
                photo = photos[acct_idx]
                hdrs = upload_headers(acct)
                client = Http(ctx.api_port)
                pre_errors = []
                pre_429 = 0
                final_res = None
                try:
                    t_pre = time.perf_counter()
                    data_offset = None
                    while True:
                        offset = 0 if data_offset is None else data_offset
                        if data_offset is not None and offset + CHUNK_BYTES >= fixture.size:
                            break
                        data = "" if data_offset is None else fixture.chunks[offset // CHUNK_BYTES]
                        body = upload_body(acct, photo, offset, data)
                        status, raw, retry_after = client.call("POST", "/v1/sync/photos/upload", body, hdrs)
                        if status == 429:
                            pre_429 += 1
                            time.sleep(int(retry_after or 5))
                            data_offset = None
                            continue
                        if status != 200:
                            pre_errors.append(f"pre:{offset}:{status}:{error_code(status, raw)}")
                            break
                        reply = json.loads(raw)
                        data_offset = reply["offset"]
                    pre_ms = round((time.perf_counter() - t_pre) * 1000, 2)
                    if pre_errors:
                        try:
                            barrier.abort()
                        except Exception:
                            pass
                        per_acct[acct_idx] = {
                            "account": acct_idx,
                            "photo_id": photo["photo_id"],
                            "pre_ms": pre_ms,
                            "pre_429": pre_429,
                            "pre_errors": pre_errors,
                            "final": None,
                        }
                        return

                    final_offset = data_offset
                    final_body = upload_body(acct, photo, final_offset, fixture.chunks[final_offset // CHUNK_BYTES])
                    if client.conn is not None and time.monotonic() - client.idle_since > 3.0:
                        client.close()
                        client.connection()
                    barrier.wait(timeout=60)
                    t0 = time.perf_counter()
                    wall_send = round(time.time(), 6)
                    try:
                        status, raw, retry_after = client.call("POST", "/v1/sync/photos/upload", final_body, hdrs)
                        ms = round((time.perf_counter() - t0) * 1000, 2)
                        wall_recv = round(time.time(), 6)
                        if status == 200:
                            reply = json.loads(raw)
                            final_res = {
                                "offset": final_offset,
                                "wall_send": wall_send,
                                "wall_recv": wall_recv,
                                "latency_ms": ms,
                                "status": status,
                                "complete": reply.get("complete"),
                                "reply_offset": reply.get("offset"),
                                "error": None,
                            }
                        else:
                            final_res = {
                                "offset": final_offset,
                                "wall_send": wall_send,
                                "wall_recv": wall_recv,
                                "latency_ms": ms,
                                "status": status,
                                "complete": False,
                                "reply_offset": None,
                                "error": f"{status}:{error_code(status, raw)}",
                                "retry_after": retry_after,
                            }
                    except Exception as exc:
                        ms = round((time.perf_counter() - t0) * 1000, 2)
                        final_res = {
                            "offset": final_offset,
                            "wall_send": wall_send,
                            "wall_recv": round(time.time(), 6),
                            "latency_ms": ms,
                            "status": -1,
                            "complete": False,
                            "reply_offset": None,
                            "error": f"exception:{type(exc).__name__}:{exc}"[:200],
                        }
                    per_acct[acct_idx] = {
                        "account": acct_idx,
                        "photo_id": photo["photo_id"],
                        "pre_ms": pre_ms,
                        "pre_429": pre_429,
                        "pre_errors": pre_errors,
                        "final": final_res,
                    }
                except Exception as exc:
                    try:
                        barrier.abort()
                    except Exception:
                        pass
                    per_acct[acct_idx] = {
                        "account": acct_idx,
                        "photo_id": photo["photo_id"],
                        "pre_errors": [f"worker_exc:{type(exc).__name__}:{exc}"[:200]],
                        "final": None,
                    }
                finally:
                    client.close()

            sampler.reset_window()
            threads = [threading.Thread(target=worker, args=(i,)) for i in range(4)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()

            time.sleep(0.05)
            after_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
            mem_win = sampler.window_summary()
            state = api.state_report()
            cur_events, _ = api.probe_events()
            round_val_events = [e for e in cur_events if e.get("seq", 0) > prev_seq]
            val_summary = analyze_validate_events(round_val_events)

            overlap_mem = None
            if len(val_summary["exits"]) == 4:
                ov_start_ns = max(e["enter_mono_ns"] for e in val_summary["exits"])
                ov_end_ns = min(e["exit_mono_ns"] for e in val_summary["exits"])
                if ov_end_ns > ov_start_ns:
                    overlap_mem = sampler.overlap_summary(ov_start_ns, ov_end_ns)
                else:
                    overlap_mem = {
                        "clock": "CLOCK_MONOTONIC_ns",
                        "overlap_start_mono_ns": ov_start_ns,
                        "overlap_end_mono_ns": ov_end_ns,
                        "sample_count": 0,
                        "peak_memory_current_bytes": None,
                        "peak_memory_current_mib": None,
                        "first_sample_mono_ns": None,
                        "last_sample_mono_ns": None,
                        "samples": [],
                    }

            ev_before = (before_snap or {}).get("events") if isinstance(before_snap, dict) else None
            ev_after_src = after_snap or mem_win.get("last_snapshot")
            ev_after = ev_after_src.get("events") if isinstance(ev_after_src, dict) else None
            ev_delta = {}
            if isinstance(ev_before, dict) and isinstance(ev_after, dict):
                for k in ("low", "high", "max", "oom", "oom_kill"):
                    b_val = ev_before.get(k)
                    a_val = ev_after.get(k)
                    if (
                        isinstance(b_val, int) and not isinstance(b_val, bool)
                        and isinstance(a_val, int) and not isinstance(a_val, bool)
                    ):
                        ev_delta[k] = a_val - b_val

            final_statuses = [
                (a["final"]["status"] if a and a.get("final") else "none") for a in per_acct
            ]
            final_latencies = [
                a["final"]["latency_ms"] for a in per_acct if a and a.get("final") and a["final"]["status"] == 200
            ]
            for idx, a in enumerate(per_acct):
                if a and a.get("final") and a["final"].get("complete"):
                    completed_photos.append(photos[idx])

            rec = {
                "round": r_num,
                "accounts": per_acct,
                "final_statuses": final_statuses,
                "final_latency_ms": spread(final_latencies),
                "validate_jpeg": val_summary,
                "memory_before": before_snap,
                "memory_after": after_snap,
                "memory_window": mem_win,
                "overlap_memory_window": overlap_mem,
                "memory_events_delta": ev_delta,
                "container_state": state,
            }
            round_records.append(rec)
            print(
                f"  round {r_num}: statuses={final_statuses} "
                f"val_enter={val_summary['enter_count']} val_exit={val_summary['exit_count']} "
                f"max_conc_val={val_summary['max_concurrent_validate_jpeg']} "
                f"overlap_ms={val_summary['four_way_overlap_ms']} "
                f"confirmed_4={val_summary['confirmed_4_way_overlap']} "
                f"cgroup_sampled_peak={mem_win['peak_memory_current_mib']} MiB "
                f"events_delta={ev_delta} oom={state['OOMKilled']} running={state['Running']}",
                flush=True,
            )

            if not state["Running"] or state["OOMKilled"] or state["ExitCode"] != 0:
                container_died = True
                failure_scene = {
                    "failed_round": r_num,
                    "container_inspect_state": state,
                    "dmesg_oom_lines": capture_dmesg_oom(),
                    "docker_logs_tail": api.logs().splitlines()[-80:],
                    "post_crash_db_checks": database_checks(ctx, db_name),
                    "post_crash_quota_tool": run_quota_check(ctx, db_name),
                }
                break

        sampler.stop()
        sampler = None
        all_events, stderr_errors = api.probe_events()
        eff_cfg = next((e for e in all_events if e["event"] == "effective_config"), None)
        final_state = api.state_report()

        verify = None
        if not container_died:
            verify = download_and_verify(ctx.api_port, fixtures, accounts, completed_photos)
            db_chk = database_checks(ctx, db_name)
            quota_chk = run_quota_check(ctx, db_name)
        else:
            db_chk = failure_scene["post_crash_db_checks"]
            quota_chk = failure_scene["post_crash_quota_tool"]
    finally:
        if sampler is not None:
            sampler.stop()
        api.stop_and_remove()

    confirmed_rounds = [r for r in round_records if r["validate_jpeg"]["confirmed_4_way_overlap"]]
    all_confirmed_final_ms = [
        a["final"]["latency_ms"]
        for r in confirmed_rounds
        for a in r["accounts"]
        if a and a.get("final") and a["final"]["status"] == 200
    ]

    return {
        "scenario": name,
        "fixture": fixture.meta,
        "rounds_planned": rounds,
        "rounds_executed": len(round_records),
        "rounds_confirmed_4_way_overlap": len(confirmed_rounds),
        "container_died": container_died,
        "container_limits": limits,
        "effective_config": eff_cfg,
        "container_state_final": final_state,
        "memory_ready": ready_snap,
        "memory_after_warmup": after_warm_snap,
        "warmup": warm_res,
        "confirmed_4_way_summary": {
            "count": len(confirmed_rounds),
            "peak_cgroup_mib_max": max(
                (r["memory_window"]["peak_memory_current_mib"] for r in confirmed_rounds),
                default=None,
            ),
            "final_chunk_ms": spread(all_confirmed_final_ms),
            "overlap_ms": spread([r["validate_jpeg"]["four_way_overlap_ms"] for r in confirmed_rounds]),
        },
        "rounds": round_records,
        "failure_scene": failure_scene,
        "download_verify": verify,
        "database_checks": db_chk,
        "quota_tool": quota_chk,
        "stderr_errors": stderr_errors,
        "db_name": db_name,
    }, (accounts, round_photos, db_name)


def run_recovery_after_oom(ctx: RunContext, fixtures: dict, db_name: str, accounts: dict, round_photos: list, failed_round: int):
    print(f"\n=== Testing recovery/resume on crashed DB {db_name} (round {failed_round}) ===", flush=True)
    api = ApiContainer(ctx, db_name, "api-recovery", probed=True)
    try:
        api.start()
        fixture = fixtures["nearcap"]
        interrupted = round_photos[failed_round - 1]
        resumed = [upload_one_photo(ctx.api_port, accounts[idx], fixture, photo) for idx, photo in enumerate(interrupted)]
        all_done = [p for r in range(failed_round) for p in round_photos[r]]
        verify = download_and_verify(ctx.api_port, fixtures, accounts, all_done)
        db_chk = database_checks(ctx, db_name)
        quota_chk = run_quota_check(ctx, db_name)
        _, stderr_errors = api.probe_events()
        state = api.state_report()
    finally:
        api.stop_and_remove()
    return {
        "db_name": db_name,
        "failed_round": failed_round,
        "resumed_photos": resumed,
        "download_verify": verify,
        "database_checks": db_chk,
        "quota_tool": quota_chk,
        "container_state": state,
        "stderr_errors": stderr_errors,
    }


def run_resume_scenario(ctx: RunContext, fixtures: dict):
    name = "resume-verify-c1"
    db_name = f"photo_{name.replace('-', '_')}"
    print(f"\n=== Running {name} (5 interruption modes x common & nearcap) ===", flush=True)
    create_db_from_template(ctx, db_name)

    def make_photo(acct, size_name):
        f = fixtures[size_name]
        return {
            "account": acct,
            "fixture": size_name,
            "meal_id": str(uuid4()),
            "photo_id": str(uuid4()),
            "sha256": f.sha256,
            "byte_size": f.size,
        }

    warm_photo = make_photo(1, "common")
    measured_photos = [
        *[make_photo(0, "common") for _ in INTERRUPTIONS],
        *[make_photo(0, "nearcap") for _ in INTERRUPTIONS],
    ]
    plan = {0: measured_photos, 1: [warm_photo]}

    setup_api = ApiContainer(ctx, db_name, f"setup-{name}", probed=False)
    try:
        setup_api.start()
        accounts = setup_accounts(ctx.api_port, plan)
    finally:
        setup_api.stop_and_remove()

    api = ApiContainer(ctx, db_name, f"api-{name}", probed=True)
    sampler = None
    try:
        api.start()
        limits = api.limits_report()
        ready_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
        sampler = CgroupSampler(api.cg_dir, api.pid, interval=0.002)
        sampler.start()

        warm_res = upload_one_photo(ctx.api_port, accounts[1], fixtures["common"], warm_photo)
        sampler.reset_window()

        results = []
        for idx, p in enumerate(measured_photos):
            kind = INTERRUPTIONS[idx % len(INTERRUPTIONS)]
            results.append(
                upload_one_photo(ctx.api_port, accounts[0], fixtures[p["fixture"]], p, interruption=kind)
            )

        after_snap = read_cgroup_snapshot(api.cg_dir, api.pid)
        mem_win = sampler.window_summary()
        sampler.stop()
        sampler = None
        all_events, stderr_errors = api.probe_events()
        eff_cfg = next((e for e in all_events if e["event"] == "effective_config"), None)
        state = api.state_report()

        verify = download_and_verify(ctx.api_port, fixtures, accounts, [warm_photo, *measured_photos])
        db_chk = database_checks(ctx, db_name)
        quota_chk = run_quota_check(ctx, db_name)
    finally:
        if sampler is not None:
            sampler.stop()
        api.stop_and_remove()

    out = {
        "scenario": name,
        "container_limits": limits,
        "effective_config": eff_cfg,
        "container_state_after": state,
        "memory_ready": ready_snap,
        "memory_after_window": after_snap,
        "memory_window": mem_win,
        "warmup": warm_res,
        "photos": results,
        "all_completed": all(r["complete"] for r in results),
        "all_resume_offsets_ok": all(r["resume_offset_ok"] for r in results),
        "download_verify": verify,
        "database_checks": db_chk,
        "quota_tool": quota_chk,
        "stderr_errors": stderr_errors,
    }
    print(
        f"  {name}: completed={sum(r['complete'] for r in results)}/{len(results)} "
        f"offsets_ok={sum(bool(r['resume_offset_ok']) for r in results)}/{len(results)} "
        f"dl_match={verify['download_sha256_match']}/{verify['photos']} "
        f"orphans={db_chk['orphan_chunks']} quota_exit={quota_chk['exit']} "
        f"cgroup_sampled_peak={mem_win['peak_memory_current_mib']} MiB",
        flush=True,
    )
    return out


# ---------------------------------------------------------------- acceptance evaluator


def _is_nonneg_int(val):
    return isinstance(val, int) and not isinstance(val, bool) and val >= 0


def _is_pos_int(val):
    return isinstance(val, int) and not isinstance(val, bool) and val > 0


def _check_memory_limit(res, scenario, failures):
    limits = res.get("container_limits")
    if not isinstance(limits, dict):
        failures.append({"scenario": scenario, "code": "memory_limit_missing_or_invalid", "detail": "container_limits missing"})
        return None
    cg_limits = limits.get("cgroup_limits")
    raw_max = cg_limits.get("memory.max") if isinstance(cg_limits, dict) else None
    parsed_max = None
    if isinstance(raw_max, str) and raw_max.isdigit():
        parsed_max = int(raw_max)
    elif _is_pos_int(raw_max):
        parsed_max = raw_max

    if parsed_max is None:
        failures.append({
            "scenario": scenario,
            "code": "memory_limit_missing_or_invalid",
            "detail": f"cgroup memory.max={raw_max!r} (expected {MEM_LIMIT_BYTES})",
        })
    elif parsed_max != MEM_LIMIT_BYTES:
        failures.append({
            "scenario": scenario,
            "code": "memory_limit_mismatch",
            "detail": f"cgroup memory.max={parsed_max} != expected={MEM_LIMIT_BYTES}",
        })

    hc = limits.get("host_config")
    hc_mem = hc.get("Memory") if isinstance(hc, dict) else None
    if not _is_pos_int(hc_mem) or hc_mem != MEM_LIMIT_BYTES:
        failures.append({
            "scenario": scenario,
            "code": "host_memory_limit_mismatch",
            "detail": f"HostConfig.Memory={hc_mem!r} != expected={MEM_LIMIT_BYTES}",
        })
    return parsed_max


def _check_memory_window(mem_win, mem_max, scenario, label, failures):
    if not isinstance(mem_win, dict):
        failures.append({"scenario": scenario, "code": "memory_samples_missing", "detail": f"{label}: memory_window missing"})
        return
    sample_count = mem_win.get("sample_count")
    if not _is_pos_int(sample_count):
        failures.append({
            "scenario": scenario,
            "code": "memory_samples_missing_or_zero",
            "detail": f"{label}: sample_count={sample_count!r}",
        })
    peak_b = mem_win.get("peak_memory_current_bytes")
    if not _is_pos_int(peak_b):
        failures.append({
            "scenario": scenario,
            "code": "memory_peak_missing_or_zero",
            "detail": f"{label}: peak_memory_current_bytes={peak_b!r}",
        })
        return
    if mem_max is not None and peak_b >= mem_max:
        failures.append({
            "scenario": scenario,
            "code": "memory_limit_reached",
            "detail": f"{label}: peak={peak_b} >= max={mem_max}",
        })


def _check_overlap_memory_samples(r, mem_max, scenario, failures):
    """Require at least one valid memory.current sample inside the 4-way validate_jpeg overlap window."""
    r_num = r.get("round")
    vj = r.get("validate_jpeg") or {}
    exits = vj.get("exits") or []
    if len(exits) != 4:
        return
    enter_monos = [e.get("enter_mono_ns") for e in exits]
    exit_monos = [e.get("exit_mono_ns") for e in exits]
    if not (all(_is_pos_int(x) for x in enter_monos) and all(_is_pos_int(x) for x in exit_monos)):
        failures.append({
            "scenario": scenario,
            "code": "overlap_window_timestamps_invalid",
            "detail": f"round={r_num}: invalid validate_jpeg enter_mono_ns/exit_mono_ns",
        })
        return
    ov_start_mono = max(enter_monos)
    ov_end_mono = min(exit_monos)
    if ov_end_mono <= ov_start_mono:
        return  # non-overlapping round; handled by overlap count check

    if "overlap_memory_window" in r:
        omw = r.get("overlap_memory_window")
        if not isinstance(omw, dict):
            failures.append({
                "scenario": scenario,
                "code": "overlap_window_memory_samples_missing",
                "detail": f"round={r_num}: overlap_memory_window is missing or null",
            })
            return
        if omw.get("clock") != "CLOCK_MONOTONIC_ns":
            failures.append({
                "scenario": scenario,
                "code": "overlap_window_clock_mismatch",
                "detail": f"round={r_num}: clock={omw.get('clock')!r} != 'CLOCK_MONOTONIC_ns'",
            })
            return
        if omw.get("overlap_start_mono_ns") != ov_start_mono or omw.get("overlap_end_mono_ns") != ov_end_mono:
            failures.append({
                "scenario": scenario,
                "code": "overlap_window_bounds_mismatch",
                "detail": (
                    f"round={r_num}: recorded=[{omw.get('overlap_start_mono_ns')}, {omw.get('overlap_end_mono_ns')}] "
                    f"!= validate_jpeg=[{ov_start_mono}, {ov_end_mono}]"
                ),
            })
            return
        raw_samples = omw.get("samples")
        in_window_vals = []
        if isinstance(raw_samples, list):
            for entry in raw_samples:
                if (
                    isinstance(entry, list)
                    and len(entry) >= 2
                    and _is_pos_int(entry[0])
                    and _is_pos_int(entry[1])
                    and ov_start_mono <= entry[0] <= ov_end_mono
                ):
                    in_window_vals.append(entry[1])
        if not in_window_vals or not _is_pos_int(omw.get("sample_count")) or not _is_pos_int(omw.get("peak_memory_current_bytes")):
            failures.append({
                "scenario": scenario,
                "code": "overlap_window_memory_samples_missing",
                "detail": (
                    f"round={r_num}: valid_in_overlap_samples={len(in_window_vals)} "
                    f"sample_count={omw.get('sample_count')!r} "
                    f"window_mono_ns=[{ov_start_mono}, {ov_end_mono}]"
                ),
            })
            return
        if mem_max is not None and max(in_window_vals) >= mem_max:
            failures.append({
                "scenario": scenario,
                "code": "memory_limit_reached",
                "detail": f"round={r_num}_overlap: peak={max(in_window_vals)} >= max={mem_max}",
            })
        return

    # Legacy raw schema without overlap_memory_window: require at least one valid sample
    # timestamped inside the 4-way overlap interval using directly comparable host clock.
    mw = r.get("memory_window") if isinstance(r.get("memory_window"), dict) else {}
    enter_walls = [e.get("enter_wall") for e in exits]
    exit_walls = [e.get("exit_wall") for e in exits]
    valid_wall_bounds = (
        all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in enter_walls)
        and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in exit_walls)
    )
    ov_start_wall = max(enter_walls) if valid_wall_bounds else None
    ov_end_wall = min(exit_walls) if valid_wall_bounds else None

    in_window_legacy = []
    for snap_key in ("peak_snapshot", "last_snapshot"):
        snap = mw.get(snap_key)
        if not isinstance(snap, dict):
            continue
        val = snap.get("memory_current")
        if not _is_pos_int(val):
            continue
        m_ns = snap.get("mono_ns")
        w_s = snap.get("wall")
        if _is_pos_int(m_ns) and ov_start_mono <= m_ns <= ov_end_mono:
            in_window_legacy.append(val)
        elif valid_wall_bounds and isinstance(w_s, (int, float)) and not isinstance(w_s, bool) and ov_start_wall <= w_s <= ov_end_wall:
            in_window_legacy.append(val)
    for item in mw.get("tail_samples") or []:
        if not isinstance(item, list):
            continue
        if len(item) == 3 and _is_pos_int(item[0]) and _is_pos_int(item[2]) and ov_start_mono <= item[0] <= ov_end_mono:
            in_window_legacy.append(item[2])
        elif (
            len(item) == 2
            and valid_wall_bounds
            and isinstance(item[0], (int, float))
            and not isinstance(item[0], bool)
            and _is_pos_int(item[1])
            and ov_start_wall <= item[0] <= ov_end_wall
        ):
            in_window_legacy.append(item[1])

    if not in_window_legacy:
        failures.append({
            "scenario": scenario,
            "code": "overlap_window_memory_samples_missing",
            "detail": (
                f"round={r_num}: no valid memory.current sample inside 4-way overlap window "
                f"wall=[{ov_start_wall}, {ov_end_wall}] mono_ns=[{ov_start_mono}, {ov_end_mono}]"
            ),
        })


def _check_memory_events(events, scenario, label, failures):
    if not isinstance(events, dict) or len(events) == 0:
        failures.append({
            "scenario": scenario,
            "code": "memory_events_missing_or_empty",
            "detail": f"{label}: events={events!r}",
        })
        return
    for key in ("max", "oom", "oom_kill"):
        if key not in events:
            failures.append({
                "scenario": scenario,
                "code": "memory_event_key_missing",
                "detail": f"{label}: missing memory.events.{key}",
            })
            continue
        val = events[key]
        if not _is_nonneg_int(val):
            failures.append({
                "scenario": scenario,
                "code": "memory_event_value_invalid",
                "detail": f"{label}: memory.events.{key}={val!r}",
            })
            continue
        if val > 0:
            failures.append({
                "scenario": scenario,
                "code": f"memory_event_{key}",
                "detail": f"{label}: memory.events.{key}={val}",
            })


def _check_container_state(state, scenario, failures):
    if not isinstance(state, dict):
        failures.append({"scenario": scenario, "code": "missing_container_state", "detail": "state missing"})
        return
    if state.get("OOMKilled") is True:
        failures.append({"scenario": scenario, "code": "container_oom_killed", "detail": str(state)})
    if (state.get("RestartCount") or 0) > 0:
        failures.append({"scenario": scenario, "code": "container_restarted", "detail": f"RestartCount={state.get('RestartCount')}"})
    if state.get("Running") is not True or state.get("ExitCode", 0) != 0:
        failures.append({
            "scenario": scenario,
            "code": "container_abnormal_exit",
            "detail": f"Status={state.get('Status')} Running={state.get('Running')} ExitCode={state.get('ExitCode')}",
        })


def _check_integrity_and_quota(result, scenario, failures):
    verify = result.get("download_verify")
    if not isinstance(verify, dict) or verify.get("photos", 0) <= 0:
        failures.append({"scenario": scenario, "code": "missing_download_verify", "detail": str(verify)})
    else:
        if verify.get("download_sha256_match") != verify.get("photos"):
            failures.append({
                "scenario": scenario,
                "code": "download_digest_mismatch",
                "detail": f"matched={verify.get('download_sha256_match')}/{verify.get('photos')}",
            })
        if verify.get("verify_confirmed") != verify.get("photos"):
            failures.append({
                "scenario": scenario,
                "code": "verify_endpoint_mismatch",
                "detail": f"confirmed={verify.get('verify_confirmed')}/{verify.get('photos')}",
            })

    db_chk = result.get("database_checks")
    if not isinstance(db_chk, dict):
        failures.append({"scenario": scenario, "code": "missing_database_checks", "detail": "database_checks missing"})
    else:
        if db_chk.get("rows_complete_and_laid_out") != db_chk.get("backup_rows") or db_chk.get("unverified_or_partial_rows"):
            failures.append({
                "scenario": scenario,
                "code": "chunk_layout_or_verification_failed",
                "detail": f"complete={db_chk.get('rows_complete_and_laid_out')}/{db_chk.get('backup_rows')} unverified={len(db_chk.get('unverified_or_partial_rows') or [])}",
            })
        if db_chk.get("orphan_chunks", 0) != 0:
            failures.append({
                "scenario": scenario,
                "code": "orphan_chunks_detected",
                "detail": f"orphan_chunks={db_chk.get('orphan_chunks')}",
            })
        if db_chk.get("quota_counters_match_rows") is not True:
            failures.append({
                "scenario": scenario,
                "code": "quota_counters_mismatch",
                "detail": f"quota_site={db_chk.get('quota_site')}",
            })
        site = db_chk.get("quota_site")
        if not isinstance(site, list) or len(site) != 3 or site[2] != 0:
            failures.append({
                "scenario": scenario,
                "code": "quota_site_pending_nonzero_or_missing",
                "detail": f"quota_site={site}",
            })

    quota_tool = result.get("quota_tool")
    if not isinstance(quota_tool, dict) or quota_tool.get("exit") != 0:
        failures.append({
            "scenario": scenario,
            "code": "quota_tool_failed",
            "detail": str(quota_tool),
        })


def _check_photo_http_statuses(photos, scenario, failures, allow_interrupted_x=False):
    if not photos:
        failures.append({"scenario": scenario, "code": "empty_photos_list", "detail": "no photos recorded"})
        return
    for p in photos:
        if p.get("complete") is not True or p.get("error"):
            failures.append({
                "scenario": scenario,
                "code": "photo_upload_failed",
                "detail": f"photo_id={p.get('photo_id')} complete={p.get('complete')} error={p.get('error')}",
            })
        for st_key, cnt in (p.get("statuses") or {}).items():
            if st_key.startswith("x:"):
                if not allow_interrupted_x:
                    failures.append({"scenario": scenario, "code": "unexpected_interrupted_status", "detail": f"{st_key}={cnt}"})
                continue
            if st_key != "200":
                failures.append({
                    "scenario": scenario,
                    "code": "abnormal_http_status",
                    "detail": f"photo_id={p.get('photo_id')} status={st_key} count={cnt}",
                })


def evaluate_acceptance(
    results_by_name: dict,
    min_confirmed_rounds: int = 5,
    dmesg_before: list | None = None,
    dmesg_after: list | None = None,
    expected_scenarios: list | None = None,
    run_id: str | None = None,
):
    failures = []
    scenario_checks = {}

    before_set = list(dmesg_before or [])
    after_list = list(dmesg_after or [])
    new_oom = [line for line in after_list if line not in before_set]
    if new_oom:
        failures.append({"scenario": "host", "code": "dmesg_new_oom_events", "detail": new_oom})

    if expected_scenarios:
        for exp in expected_scenarios:
            if exp == "single-common" and "single-common-c1" not in results_by_name:
                failures.append({"scenario": "single-common-c1", "code": "missing_scenario_result", "detail": "not produced"})
            elif exp == "single-nearcap" and "single-nearcap-c1" not in results_by_name:
                failures.append({"scenario": "single-nearcap-c1", "code": "missing_scenario_result", "detail": "not produced"})
            elif exp == "burst-c4" and not any(k.startswith("burst-nearcap-c4-") for k in results_by_name):
                failures.append({"scenario": "burst-nearcap-c4", "code": "missing_scenario_result", "detail": "not produced"})
            elif exp == "resume" and "resume-verify-c1" not in results_by_name:
                failures.append({"scenario": "resume-verify-c1", "code": "missing_scenario_result", "detail": "not produced"})

    total_confirmed_4_way = 0
    saw_burst = False

    for name, res in sorted(results_by_name.items()):
        sc_failures = []
        mem_max = _check_memory_limit(res, name, sc_failures)

        if res.get("stderr_errors"):
            sc_failures.append({"scenario": name, "code": "api_stderr_errors", "detail": res["stderr_errors"][:5]})

        warm = res.get("warmup")
        if warm is not None and (warm.get("complete") is not True or warm.get("error")):
            sc_failures.append({"scenario": name, "code": "warmup_failed", "detail": str(warm)})

        if name.startswith("single-"):
            _check_container_state(res.get("container_state_after"), name, sc_failures)
            _check_memory_events((res.get("memory_after_window") or {}).get("events"), name, "after_window", sc_failures)
            _check_memory_window(res.get("memory_window"), mem_max, name, "window", sc_failures)
            _check_photo_http_statuses(res.get("photos"), name, sc_failures, allow_interrupted_x=False)
            _check_integrity_and_quota(res, name, sc_failures)

        elif name.startswith("burst-nearcap-c4-"):
            saw_burst = True
            if res.get("container_died"):
                sc_failures.append({"scenario": name, "code": "container_died_during_burst", "detail": str((res.get("failure_scene") or {}).get("container_inspect_state"))})
            _check_container_state(res.get("container_state_final"), name, sc_failures)
            rounds_list = res.get("rounds") or []
            if not rounds_list:
                sc_failures.append({"scenario": name, "code": "empty_burst_rounds", "detail": "no rounds recorded"})
            confirmed_in_run = 0
            for r in rounds_list:
                r_num = r.get("round")
                if r.get("final_statuses") != [200, 200, 200, 200]:
                    sc_failures.append({"scenario": name, "code": "abnormal_http_status", "detail": f"round={r_num} statuses={r.get('final_statuses')}"})
                for a in r.get("accounts") or []:
                    if not a or a.get("pre_errors"):
                        sc_failures.append({"scenario": name, "code": "pre_chunk_error", "detail": f"round={r_num} pre_errors={a.get('pre_errors') if a else None}"})
                    fin = a.get("final") if a else None
                    if not fin or fin.get("status") != 200 or fin.get("complete") is not True or fin.get("error"):
                        sc_failures.append({"scenario": name, "code": "final_chunk_failed", "detail": f"round={r_num} final={fin}"})
                _check_container_state(r.get("container_state"), name, sc_failures)
                _check_memory_events((r.get("memory_after") or {}).get("events"), name, f"round_{r_num}", sc_failures)
                _check_memory_events(r.get("memory_events_delta"), name, f"round_{r_num}_delta", sc_failures)
                _check_memory_window(r.get("memory_window"), mem_max, name, f"round_{r_num}", sc_failures)
                _check_overlap_memory_samples(r, mem_max, name, sc_failures)
                vj = r.get("validate_jpeg") or {}
                if any(not e.get("ok") for e in vj.get("exits") or []):
                    sc_failures.append({"scenario": name, "code": "validate_jpeg_error", "detail": f"round={r_num}"})
                if (
                    vj.get("confirmed_4_way_overlap") is True
                    and vj.get("enter_count") == 4
                    and vj.get("exit_count") == 4
                    and vj.get("max_concurrent_validate_jpeg") == 4
                    and (vj.get("four_way_overlap_ms") or 0) > 0
                ):
                    confirmed_in_run += 1
            total_confirmed_4_way += confirmed_in_run
            _check_integrity_and_quota(res, name, sc_failures)

        elif name.startswith("resume-"):
            _check_container_state(res.get("container_state_after"), name, sc_failures)
            _check_memory_events((res.get("memory_after_window") or {}).get("events"), name, "after_window", sc_failures)
            _check_memory_window(res.get("memory_window"), mem_max, name, "window", sc_failures)
            if res.get("all_completed") is not True:
                sc_failures.append({"scenario": name, "code": "resume_incomplete", "detail": "all_completed is not True"})
            if res.get("all_resume_offsets_ok") is not True:
                bad = [
                    {
                        "fixture": p.get("fixture"),
                        "interruption": p.get("interruption"),
                        "expected": p.get("expected_offsets"),
                        "got": p.get("resume_offset"),
                        "complete": p.get("resume_complete"),
                    }
                    for p in res.get("photos") or []
                    if p.get("resume_offset_ok") is not True
                ]
                sc_failures.append({"scenario": name, "code": "resume_offset_mismatch", "detail": bad})
            _check_photo_http_statuses(res.get("photos"), name, sc_failures, allow_interrupted_x=True)
            _check_integrity_and_quota(res, name, sc_failures)

        scenario_checks[name] = {"passed": len(sc_failures) == 0, "failure_count": len(sc_failures)}
        failures.extend(sc_failures)

    if saw_burst and total_confirmed_4_way < min_confirmed_rounds:
        failures.append({
            "scenario": "burst-nearcap-c4",
            "code": "insufficient_confirmed_4_way_overlap",
            "detail": f"confirmed={total_confirmed_4_way} < required={min_confirmed_rounds}",
        })

    return {
        "run_id": run_id,
        "passed": len(failures) == 0,
        "min_confirmed_rounds": min_confirmed_rounds,
        "confirmed_4_way_rounds_total": total_confirmed_4_way if saw_burst else None,
        "scenario_checks": scenario_checks,
        "failures": failures,
    }


def evaluate_directory(target_dir: Path, min_confirmed_rounds: int):
    env_path = target_dir / "environment.json"
    dmesg_before = json.loads(env_path.read_text()).get("dmesg_oom_before", []) if env_path.exists() else []
    dmesg_after_path = target_dir / "dmesg_oom_after.json"
    dmesg_after = json.loads(dmesg_after_path.read_text()) if dmesg_after_path.exists() else []

    results = {}
    for p in sorted(target_dir.glob("*.json")):
        stem = p.stem
        if stem.startswith(("single-", "burst-nearcap-c4-", "resume-")) and not stem.endswith("-recovery"):
            results[stem] = json.loads(p.read_text())
    if not results:
        verdict = {
            "run_id": None,
            "passed": False,
            "min_confirmed_rounds": min_confirmed_rounds,
            "confirmed_4_way_rounds_total": None,
            "scenario_checks": {},
            "failures": [{"scenario": "evaluator", "code": "no_scenario_files_found", "detail": str(target_dir)}],
        }
    else:
        verdict = evaluate_acceptance(
            results,
            min_confirmed_rounds=min_confirmed_rounds,
            dmesg_before=dmesg_before,
            dmesg_after=dmesg_after,
        )
    (target_dir / "verdict.json").write_text(json.dumps(verdict, indent=2, ensure_ascii=False) + "\n")
    return verdict


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evaluate-dir", type=Path, default=None, help="Evaluate existing raw output dir and write verdict.json")
    parser.add_argument("--workdir", type=Path, default=None)
    parser.add_argument("--out-dir", type=Path, default=None)
    parser.add_argument("--image", default=None)
    parser.add_argument("--source-sha", default=None)
    parser.add_argument("--run-id", default=None)
    parser.add_argument("--api-port", type=int, default=None)
    parser.add_argument("--rounds", type=int, default=8)
    parser.add_argument("--single-count", type=int, default=5)
    parser.add_argument("--min-confirmed-rounds", type=int, default=None)
    parser.add_argument(
        "--scenarios",
        default=",".join(ALL_SCENARIOS),
        help="Comma-separated subset of: single-common,single-nearcap,burst-c4,resume",
    )
    args = parser.parse_args()

    min_confirmed = args.min_confirmed_rounds if args.min_confirmed_rounds is not None else min(args.rounds, 5)

    if args.evaluate_dir is not None:
        verdict = evaluate_directory(args.evaluate_dir, min_confirmed_rounds=min_confirmed)
        print(json.dumps({"passed": verdict["passed"], "failures": verdict["failures"]}, ensure_ascii=False))
        return 0 if verdict["passed"] else 1

    if not (args.workdir and args.image and args.source_sha):
        parser.error("--workdir, --image, and --source-sha are required unless --evaluate-dir is given")

    selected = [s.strip() for s in args.scenarios.split(",") if s.strip()]
    unknown = [s for s in selected if s not in ALL_SCENARIOS]
    if unknown:
        parser.error(f"unknown scenarios: {unknown}")

    run_id = args.run_id or f"{time.strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:8]}"
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,48}", run_id):
        parser.error(f"invalid --run-id: {run_id}")
    invocation_id = uuid4().hex
    if args.out_dir is not None:
        out_dir = args.out_dir
    else:
        out_dir = args.workdir / "out" / f"{run_id}-{invocation_id[:12]}"
    try:
        out_dir.parent.mkdir(parents=True, exist_ok=True)
        os.mkdir(out_dir)  # atomic mkdir(2): refuses pre-existing path and concurrent race
    except FileExistsError:
        print(f"REFUSED: output directory already exists: {out_dir}", file=sys.stderr, flush=True)
        return 2
    print(f"Run {run_id} invocation={invocation_id} out_dir={out_dir}", flush=True)

    ctx = RunContext(
        run_id,
        args.workdir,
        out_dir,
        args.image,
        api_port=args.api_port,
        invocation_id=invocation_id,
    )
    results_by_name = {}
    dmesg_before = capture_dmesg_oom()
    dmesg_after = dmesg_before
    verdict = None
    cleanup_report = None

    try:
        runtime_meta = ctx.prepare_runtime_files()
        manifest = json.loads((args.workdir / "fixtures" / "manifest.json").read_text())
        fixtures = {
            k: Fixture(args.workdir / "fixtures", k, meta)
            for k, meta in manifest["fixtures"].items()
        }

        pg_vol = ctx.create_pg_volume()
        net_meta = ctx.create_network()

        env_info = {
            "run_id": ctx.run_id,
            "invocation_id": ctx.invocation_id,
            "out_dir": str(out_dir),
            "runtime_dir": runtime_meta["runtime_dir"],
            "runtime_files_sha256": runtime_meta["files_sha256"],
            "api_port": ctx.api_port,
            "network": net_meta,
            "pg_volume": pg_vol,
            "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "source_sha": args.source_sha,
            "api_image_tag": args.image,
            "api_image_inspect": json.loads(sh(["docker", "image", "inspect", args.image]).stdout)[0],
            "postgres_image_inspect": json.loads(sh(["docker", "image", "inspect", "postgres:17.4"]).stdout)[0],
            "uname": sh(["uname", "-a"]).stdout.strip(),
            "os_release": read_text("/etc/os-release"),
            "lscpu": sh(["lscpu"]).stdout.strip(),
            "free_b": sh(["free", "-b"]).stdout.strip(),
            "swapon": sh(["swapon", "--show"]).stdout.strip(),
            "cgroup_fs": sh(["stat", "-fc", "%T", "/sys/fs/cgroup"]).stdout.strip(),
            "docker_version": sh(["docker", "version", "--format", "{{json .}}"]).stdout.strip(),
            "docker_info": sh(["docker", "info", "--format", "{{json .}}"]).stdout.strip(),
            "uptime_start": sh(["uptime"]).stdout.strip(),
            "dmesg_oom_before": dmesg_before,
            "fixtures_manifest": manifest,
        }
        (out_dir / "environment.json").write_text(json.dumps(env_info, indent=2) + "\n")

        pg_cid = sh([
            "docker", "run", "-d",
            "--name", ctx.pg_container_name,
            *ctx.label_args,
            "--network", ctx.net_id,
            "--memory", "768m",
            "--restart", "no",
            "-v", f"{pg_vol}:/var/lib/postgresql/data",
            "-e", f"POSTGRES_USER={PG_USER}",
            "-e", f"POSTGRES_PASSWORD={PG_PASS}",
            "-e", "POSTGRES_DB=postgres",
            PG_DIGEST,
        ]).stdout.strip()
        ctx.pg_container_id = pg_cid
        ctx.register_container(pg_cid, ctx.pg_container_name)

        for _ in range(60):
            r = sh(["docker", "exec", pg_cid, "pg_isready", "-U", PG_USER], check=False)
            if r.returncode == 0:
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("Isolated postgres did not become ready")

        pg_sql(ctx, "postgres", f'CREATE DATABASE "{TEMPLATE_DB}";')
        tpl_url = f"postgresql+psycopg://{PG_USER}:{PG_PASS}@{ctx.pg_container_name}/{TEMPLATE_DB}"
        sh([
            "docker", "run", "--rm",
            *ctx.label_args,
            "--network", ctx.net_id,
            "-e", "ENVIRONMENT=test",
            "-e", "PROVIDER=mock",
            "-e", f"AUTH_PEPPER={PEPPER}",
            "-e", f"DATABASE_URL={tpl_url}",
            "--entrypoint", "alembic",
            ctx.image,
            "upgrade", "head",
        ])
        alembic_rev = pg_sql(ctx, TEMPLATE_DB, "SELECT version_num FROM alembic_version;")
        print(
            f"Run {ctx.run_id}: isolated PostgreSQL ready (vol={pg_vol}, net={ctx.net_name}, port={ctx.api_port}); "
            f"alembic={alembic_rev}",
            flush=True,
        )
        (out_dir / "alembic_version.txt").write_text(alembic_rev + "\n")

        if "single-common" in selected:
            s_common = run_single_scenario(ctx, fixtures, "common", count=args.single_count)
            results_by_name[s_common["scenario"]] = s_common
            (out_dir / "single-common-c1.json").write_text(json.dumps(s_common, indent=2) + "\n")

        if "single-nearcap" in selected:
            s_nearcap = run_single_scenario(ctx, fixtures, "nearcap", count=args.single_count)
            results_by_name[s_nearcap["scenario"]] = s_nearcap
            (out_dir / "single-nearcap-c1.json").write_text(json.dumps(s_nearcap, indent=2) + "\n")

        if "burst-c4" in selected:
            burst1, ctx1 = run_burst_c4_scenario(ctx, fixtures, "run1", rounds=args.rounds)
            results_by_name[burst1["scenario"]] = burst1
            (out_dir / "burst-nearcap-c4-run1.json").write_text(json.dumps(burst1, indent=2) + "\n")

            if burst1["container_died"]:
                rec1 = run_recovery_after_oom(
                    ctx, fixtures,
                    ctx1[2], ctx1[0], ctx1[1], burst1["failure_scene"]["failed_round"],
                )
                (out_dir / "burst-nearcap-c4-run1-recovery.json").write_text(json.dumps(rec1, indent=2) + "\n")

        if "resume" in selected:
            resume_res = run_resume_scenario(ctx, fixtures)
            results_by_name[resume_res["scenario"]] = resume_res
            (out_dir / "resume-verify-c1.json").write_text(json.dumps(resume_res, indent=2) + "\n")

        dmesg_after = capture_dmesg_oom()
        (out_dir / "dmesg_oom_after.json").write_text(json.dumps(dmesg_after, indent=2) + "\n")
        (out_dir / "uptime_end.txt").write_text(sh(["uptime"]).stdout.strip() + "\n")

        verdict = evaluate_acceptance(
            results_by_name,
            min_confirmed_rounds=min_confirmed,
            dmesg_before=dmesg_before,
            dmesg_after=dmesg_after,
            expected_scenarios=selected,
            run_id=ctx.run_id,
        )
        (out_dir / "verdict.json").write_text(json.dumps(verdict, indent=2, ensure_ascii=False) + "\n")
        print(
            f"\n=== Acceptance verdict: passed={verdict['passed']} failures={len(verdict['failures'])} ===",
            flush=True,
        )
        if not verdict["passed"]:
            for f in verdict["failures"]:
                print(f"  FAIL [{f['scenario']}] {f['code']}: {f['detail']}", file=sys.stderr, flush=True)
    except Exception as exc:
        dmesg_after = capture_dmesg_oom()
        (out_dir / "dmesg_oom_after.json").write_text(json.dumps(dmesg_after, indent=2) + "\n")
        verdict = evaluate_acceptance(
            results_by_name,
            min_confirmed_rounds=min_confirmed,
            dmesg_before=dmesg_before,
            dmesg_after=dmesg_after,
            expected_scenarios=selected,
            run_id=ctx.run_id,
        )
        verdict["passed"] = False
        verdict["failures"].append({
            "scenario": "runner",
            "code": "runtime_exception",
            "detail": f"{type(exc).__name__}: {exc}",
            "traceback": traceback.format_exc()[-2000:],
        })
        (out_dir / "verdict.json").write_text(json.dumps(verdict, indent=2, ensure_ascii=False) + "\n")
        print(f"RUNTIME FAILURE [{type(exc).__name__}]: {exc}", file=sys.stderr, flush=True)
    finally:
        cleanup_report = ctx.cleanup()

    ok = bool(verdict and verdict.get("passed")) and bool(cleanup_report and cleanup_report.get("ok"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
