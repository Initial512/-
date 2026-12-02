"""Read-only probe runner for unmodified production API image.

Mounted read-only at /run/probe/serve_probe.py inside the pinned API container.
It does not alter any request path, concurrency limit, or validation behavior.
It only:
  1. Emits the effective API Settings and photo constants at startup.
  2. Observes RequestLimits.admit/release for in-flight photo concurrency.
  3. Observes app.meal_photos.validate_jpeg entry/exit with monotonic timestamps
     and exact active concurrency count (flushed line-by-line to stderr so
     events survive even if the container is OOM-killed mid-validation).
"""

import asyncio
import json
import os
import sys
import threading
import time
import platform
from collections import Counter

import PIL
import uvicorn

from app import main as api
from app import meal_photos
from app.config import Settings

_LOCK = threading.Lock()
_SEQ = 0
_ACTIVE_VALIDATE = 0
_ACTIVE_CALLS = {}
_PHOTO_INFLIGHT = 0
_PHOTO_ACCOUNT_INFLIGHT = 0
_REJECTED = Counter()


def _emit(payload):
    line = "PROBE " + json.dumps(payload, separators=(",", ":"), sort_keys=True) + "\n"
    os.write(2, line.encode("utf-8"))


def _install_probes():
    orig_admit = api.RequestLimits.admit
    orig_leave = api.RequestLimits.leave

    def admit(self, *buckets):
        global _PHOTO_INFLIGHT, _PHOTO_ACCOUNT_INFLIGHT
        admitted = orig_admit(self, *buckets)
        with self.lock:
            route = self.active.get(("photo", None), 0)
            account = max(
                (
                    n
                    for (group, owner), n in self.active.items()
                    if group == "photo" and owner is not None
                ),
                default=0,
            )
            rejected_kind = None
            if not admitted:
                for key, limit in buckets:
                    if self.active[key] >= limit:
                        kind = key[0]
                        if kind not in ("peer", "preauth"):
                            kind += ":route" if key[1] is None else ":account"
                        rejected_kind = kind
                        break
        with _LOCK:
            _PHOTO_INFLIGHT = route
            _PHOTO_ACCOUNT_INFLIGHT = account
            if rejected_kind is not None:
                _REJECTED[rejected_kind] += 1
                _emit(
                    {
                        "event": "rejected_429",
                        "kind": rejected_kind,
                        "wall": round(time.time(), 6),
                        "mono_ns": time.monotonic_ns(),
                        "photo_inflight": route,
                    }
                )
        return admitted

    def leave(self, *buckets):
        global _PHOTO_INFLIGHT, _PHOTO_ACCOUNT_INFLIGHT
        try:
            return orig_leave(self, *buckets)
        finally:
            with self.lock:
                route = self.active.get(("photo", None), 0)
                account = max(
                    (
                        n
                        for (group, owner), n in self.active.items()
                        if group == "photo" and owner is not None
                    ),
                    default=0,
                )
            with _LOCK:
                _PHOTO_INFLIGHT = route
                _PHOTO_ACCOUNT_INFLIGHT = account

    api.RequestLimits.admit = admit
    api.RequestLimits.leave = leave

    orig_validate_jpeg = meal_photos.validate_jpeg

    def traced_validate_jpeg(raw, max_edge, max_pixels):
        global _SEQ, _ACTIVE_VALIDATE
        enter_ns = time.monotonic_ns()
        enter_wall = time.time()
        tid = threading.get_ident()
        raw_bytes = len(raw)
        with _LOCK:
            _SEQ += 1
            seq = _SEQ
            _ACTIVE_VALIDATE += 1
            active_at_enter = _ACTIVE_VALIDATE
            rec = {"seq": seq, "max_active": active_at_enter}
            _ACTIVE_CALLS[seq] = rec
            for other in _ACTIVE_CALLS.values():
                if active_at_enter > other["max_active"]:
                    other["max_active"] = active_at_enter
            photo_inflight = _PHOTO_INFLIGHT
            photo_account_inflight = _PHOTO_ACCOUNT_INFLIGHT
        _emit(
            {
                "event": "validate_jpeg_enter",
                "seq": seq,
                "tid": tid,
                "raw_bytes": raw_bytes,
                "max_edge": max_edge,
                "max_pixels": max_pixels,
                "enter_mono_ns": enter_ns,
                "enter_wall": round(enter_wall, 6),
                "active_at_enter": active_at_enter,
                "photo_inflight": photo_inflight,
                "photo_account_inflight": photo_account_inflight,
            }
        )
        ok = False
        err = None
        try:
            res = orig_validate_jpeg(raw, max_edge, max_pixels)
            ok = True
            return res
        except Exception as exc:
            err = f"{type(exc).__name__}:{exc}"[:160]
            raise
        finally:
            exit_ns = time.monotonic_ns()
            exit_wall = time.time()
            with _LOCK:
                rec = _ACTIVE_CALLS.pop(seq, {"max_active": active_at_enter})
                _ACTIVE_VALIDATE -= 1
                active_at_exit = _ACTIVE_VALIDATE
                max_active_during = rec["max_active"]
            _emit(
                {
                    "event": "validate_jpeg_exit",
                    "seq": seq,
                    "tid": tid,
                    "raw_bytes": raw_bytes,
                    "enter_mono_ns": enter_ns,
                    "exit_mono_ns": exit_ns,
                    "enter_wall": round(enter_wall, 6),
                    "exit_wall": round(exit_wall, 6),
                    "duration_ms": round((exit_ns - enter_ns) / 1e6, 3),
                    "active_at_enter": active_at_enter,
                    "max_active_during": max_active_during,
                    "active_at_exit": active_at_exit,
                    "ok": ok,
                    "error": err,
                }
            )

    meal_photos.validate_jpeg = traced_validate_jpeg


def _dump_effective_config(cfg):
    _emit(
        {
            "event": "effective_config",
            "wall": round(time.time(), 6),
            "python": platform.python_version(),
            "pillow": PIL.__version__,
            "uvicorn": uvicorn.__version__,
            "pid": os.getpid(),
            "settings": {
                "environment": cfg.environment,
                "service_role": cfg.service_role,
                "auth_mode": cfg.auth_mode,
                "provider": cfg.provider,
                "allow_real_ai": cfg.allow_real_ai,
                "mock_mail_capture": cfg.mock_mail_capture,
                "mock_auto_allowance": cfg.mock_auto_allowance,
                "photo_upload_concurrency": cfg.photo_upload_concurrency,
                "photo_per_account_concurrency": 1,
                "chunk_bytes": meal_photos.CHUNK_BYTES,
                "max_photo_bytes": meal_photos.MAX_PHOTO_BYTES,
                "photo_request_bytes": meal_photos.PHOTO_REQUEST_BYTES,
                "max_photo_edge": meal_photos.MAX_PHOTO_EDGE,
                "max_photo_pixels": meal_photos.MAX_PHOTO_PIXELS,
                "sealed_overhead": meal_photos.SEALED_OVERHEAD,
                "request_body_timeout_seconds": cfg.request_body_timeout_seconds,
                "max_body_bytes": cfg.max_body_bytes,
                "peer_body_concurrency": cfg.peer_body_concurrency,
                "preauth_concurrency": cfg.preauth_concurrency,
                "db_pool_size": cfg.db_pool_size,
                "db_max_overflow": cfg.db_max_overflow,
                "access_ttl_seconds": cfg.access_ttl_seconds,
                "photo_user_bytes": cfg.photo_user_bytes,
                "photo_site_bytes": cfg.photo_site_bytes,
                "photo_user_objects": cfg.photo_user_objects,
                "photo_site_objects": cfg.photo_site_objects,
                "photo_disk_path": cfg.photo_disk_path,
                "photo_disk_min_free_bytes": cfg.photo_disk_min_free_bytes,
            },
        }
    )


async def main():
    _install_probes()
    cfg = Settings()
    _dump_effective_config(cfg)
    app = api.create_app(cfg)
    forwarded_allow_ips = os.environ.get("FORWARDED_ALLOW_IPS", "172.30.99.1")
    config = uvicorn.Config(
        app,
        host="0.0.0.0",
        port=8000,
        proxy_headers=True,
        forwarded_allow_ips=forwarded_allow_ips,
        access_log=False,
    )
    server = uvicorn.Server(config)
    await server.serve()


if __name__ == "__main__":
    asyncio.run(main())
