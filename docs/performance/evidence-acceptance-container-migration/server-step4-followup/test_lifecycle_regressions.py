#!/usr/bin/env python3
"""Failure regressions and normal control for P1 (ownership/alias) & P2 (DB exit 0).

Runs entirely with mock Docker commands and disposable temporary directories on
disk (never touches live Docker containers or existing services). Writes a
structured JSON report and exits 0 iff every regression and control passes.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_lifecycle import CommandResult, IsolatedLifecycle, OwnershipError

OWNED_NETWORK_ID = "a" * 64
FOREIGN_NETWORK_ID = "b" * 64


class MockDocker:
    def __init__(
        self,
        *,
        preexisting: dict[str, str] | None = None,
        containers_before_cleanup: str = "",
        db_inspect_rc: int = 0,
        db_inspect_stdout: str = "false|exited|0",
        running_after_stop: str = "",
        residual_after_down: str = "",
    ):
        self.preexisting = preexisting or {}
        self.containers_before_cleanup = containers_before_cleanup
        self.db_inspect_rc = db_inspect_rc
        self.db_inspect_stdout = db_inspect_stdout
        self.running_after_stop = running_after_stop
        self.residual_after_down = residual_after_down
        self.calls: list[dict] = []
        self.project = None
        self.network_fault: dict[str, CommandResult] = {}

    def run(self, label, cmd, cwd, env, display) -> CommandResult:
        self.calls.append({"label": label, "cmd": cmd})
        if label in self.preexisting:
            return CommandResult(0, self.preexisting[label], "")
        if label.startswith("p1.pre_"):
            return CommandResult(0, "", "")
        if label == "p1.verify_containers_before_cleanup":
            return CommandResult(0, self.containers_before_cleanup, "")
        if label == "p1.verify_volumes_before_cleanup":
            return CommandResult(0, "", "")
        if label in self.network_fault:
            return self.network_fault[label]
        if label in ("p1.verify_networks_label", "p1.verify_networks_name"):
            assert "--no-trunc" in cmd
            return CommandResult(0, OWNED_NETWORK_ID if self.project else "", "")
        if label == "p1.verify_network_identity":
            assert cmd[3] == OWNED_NETWORK_ID
            return CommandResult(0, f"{OWNED_NETWORK_ID}|{self.project}_default|{self.project}\n", "")
        if label == "p1.verify_container_networks":
            return CommandResult(0, OWNED_NETWORK_ID, "")
        if label == "p2.verify_db_stopped_exact_zero":
            return CommandResult(
                self.db_inspect_rc,
                self.db_inspect_stdout,
                "" if self.db_inspect_rc == 0 else "Error: No such object",
            )
        if label == "p2.verify_no_running_project_containers":
            return CommandResult(0, self.running_after_stop, "")
        if label.startswith("p2.verify_no_"):
            return CommandResult(0, self.residual_after_down, "")
        return CommandResult(0, "", "")

    def record_infra(self, lifecycle: IsolatedLifecycle) -> None:
        self.project = lifecycle.owned.project
        lifecycle.record_created_infra(network_id=OWNED_NETWORK_ID, volume_name=f"{self.project}_pgdata")


def run_case_p1_existing_compose_preflight(sandbox: Path) -> dict:
    """P1-A: Pre-existing same-name Compose resource rejected before startup/stop/down/rmtree."""
    mock = MockDocker(
        preexisting={
            "p1.pre_containers_label": "existing-cid-111",
            "p1.pre_volumes_name": "qingshi-accept-d24-dup_pgdata",
        }
    )
    out_dir = sandbox / "out-p1a"
    base_tmp = sandbox / "tmp-p1a"
    lc = IsolatedLifecycle(
        base_tmp_dir=base_tmp,
        output_dir=out_dir,
        runner=mock.run,
        docker_prefix=["docker"],
        project_override="qingshi-accept-d24-dup",
    )
    refused = False
    err_msg = ""
    try:
        lc.allocate_exclusive()
    except OwnershipError as exc:
        refused = True
        err_msg = str(exc)

    assert refused, "Expected pre-existing Compose resources to be rejected"
    assert not base_tmp.exists(), "No temp work dir should be created when preflight rejects"
    assert not any("stop" in c["label"] or "down" in c["label"] for c in mock.calls)
    return {
        "name": "p1_existing_compose_resource_preflight",
        "status": "PASSED",
        "refused": refused,
        "error": err_msg,
        "temp_dir_created": base_tmp.exists(),
        "calls": mock.calls,
    }


def run_case_p1_unowned_container_before_cleanup(sandbox: Path) -> dict:
    """P1-B: Unowned container found under project label -> refused BEFORE stop, down -v, rmtree."""
    mock = MockDocker(containers_before_cleanup="owned-db-cid-123\nunowned-foreign-cid-999\n")
    out_dir = sandbox / "out-p1b"
    base_tmp = sandbox / "tmp-p1b"
    lc = IsolatedLifecycle(base_tmp_dir=base_tmp, output_dir=out_dir, runner=mock.run, docker_prefix=["docker"])
    owned = lc.allocate_exclusive()
    lc.record_created_container("owned-db-cid-123", is_db=True)

    stop_calls, down_calls = [], []
    ok, info = lc.cleanup(
        compose_stop_fn=lambda: (stop_calls.append("stop"), CommandResult(0, "", ""))[1],
        compose_down_v_fn=lambda: (down_calls.append("down -v"), CommandResult(0, "", ""))[1],
    )
    assert ok is False, info
    assert len(stop_calls) == 0, "stop MUST NOT be called on ownership mismatch"
    assert len(down_calls) == 0, "down -v MUST NOT be called on ownership mismatch"
    assert owned.work_dir.is_dir(), "work_dir MUST be preserved on ownership mismatch"
    assert info["scene_preserved"] is True and info["ownership_verified"] is False
    return {
        "name": "p1_unowned_container_before_cleanup",
        "status": "PASSED",
        "cleanup_ok": ok,
        "stop_calls": len(stop_calls),
        "down_v_calls": len(down_calls),
        "work_dir_preserved": owned.work_dir.is_dir(),
        "info": info,
    }


def run_case_p1_path_alias_to_existing_dir(sandbox: Path) -> dict:
    """P1-C: Symlink / path alias pointing to pre-existing directory rejected BEFORE stop, down -v, rmtree."""
    existing_dir = sandbox / "existing-protected-dir"
    existing_dir.mkdir(parents=True)
    sentinel = existing_dir / "keep.txt"
    sentinel.write_text("DO_NOT_DELETE\n", encoding="ascii")

    mock = MockDocker(containers_before_cleanup="owned-db-cid-456\n")
    out_dir = sandbox / "out-p1c"
    base_tmp = sandbox / "tmp-p1c"
    lc = IsolatedLifecycle(base_tmp_dir=base_tmp, output_dir=out_dir, runner=mock.run, docker_prefix=["docker"])
    owned = lc.allocate_exclusive()
    lc.record_created_container("owned-db-cid-456", is_db=True)

    # Create a symlink alias pointing to the pre-existing directory
    alias_path = base_tmp / "alias-to-existing"
    os.symlink(existing_dir, alias_path)

    stop_calls, down_calls = [], []
    ok, info = lc.cleanup(
        compose_stop_fn=lambda: (stop_calls.append("stop"), CommandResult(0, "", ""))[1],
        compose_down_v_fn=lambda: (down_calls.append("down -v"), CommandResult(0, "", ""))[1],
        target_work_dir=alias_path,
    )
    assert ok is False, info
    assert len(stop_calls) == 0, "stop MUST NOT be called when path is symlink/alias"
    assert len(down_calls) == 0, "down -v MUST NOT be called when path is symlink/alias"
    assert existing_dir.is_dir() and sentinel.read_text(encoding="ascii") == "DO_NOT_DELETE\n"
    assert owned.work_dir.is_dir()
    return {
        "name": "p1_path_alias_to_existing_dir",
        "status": "PASSED",
        "cleanup_ok": ok,
        "stop_calls": len(stop_calls),
        "down_v_calls": len(down_calls),
        "existing_dir_intact": existing_dir.is_dir(),
        "sentinel_intact": sentinel.read_text(encoding="ascii").strip() == "DO_NOT_DELETE",
        "info": info,
    }


def run_case_p2_db_exit_137(sandbox: Path) -> dict:
    """P2-A: DB inspect returns false|exited|137 -> refuse down -v and rmtree, preserve scene, return non-zero."""
    mock = MockDocker(
        containers_before_cleanup="owned-db-cid-137\n",
        db_inspect_rc=0,
        db_inspect_stdout="false|exited|137\n",
    )
    out_dir = sandbox / "out-p2a"
    base_tmp = sandbox / "tmp-p2a"
    lc = IsolatedLifecycle(base_tmp_dir=base_tmp, output_dir=out_dir, runner=mock.run, docker_prefix=["docker"])
    owned = lc.allocate_exclusive()
    lc.record_created_container("owned-db-cid-137", is_db=True)
    mock.record_infra(lc)
    diag = owned.work_dir / "diag.txt"
    diag.write_text("db-oom-killed-137\n", encoding="ascii")

    stop_calls, down_calls = [], []
    ok, info = lc.cleanup(
        compose_stop_fn=lambda: (stop_calls.append("stop"), CommandResult(0, "", ""))[1],
        compose_down_v_fn=lambda: (down_calls.append("down -v"), CommandResult(0, "", ""))[1],
    )
    assert ok is False, info
    assert len(stop_calls) == 1
    assert len(down_calls) == 0, "down -v MUST NOT run when DB exited 137"
    assert owned.work_dir.is_dir() and diag.is_file(), "work_dir and diagnostics MUST be preserved"
    assert info["db_inspect_output"] == "false|exited|137"
    assert info["db_stop_verified"] is False and info["scene_preserved"] is True
    return {
        "name": "p2_db_nonzero_exit_137",
        "status": "PASSED",
        "cleanup_ok": ok,
        "stop_calls": len(stop_calls),
        "down_v_calls": len(down_calls),
        "work_dir_preserved": owned.work_dir.is_dir(),
        "diag_preserved": diag.is_file(),
        "info": info,
    }


def run_case_p2_db_status_check_failed(sandbox: Path) -> dict:
    """P2-B: DB inspect exits non-zero (rc=1) -> refuse down -v and rmtree, preserve scene, return non-zero."""
    mock = MockDocker(
        containers_before_cleanup="owned-db-cid-err\n",
        db_inspect_rc=1,
        db_inspect_stdout="",
    )
    out_dir = sandbox / "out-p2b"
    base_tmp = sandbox / "tmp-p2b"
    lc = IsolatedLifecycle(base_tmp_dir=base_tmp, output_dir=out_dir, runner=mock.run, docker_prefix=["docker"])
    owned = lc.allocate_exclusive()
    lc.record_created_container("owned-db-cid-err", is_db=True)
    mock.record_infra(lc)

    stop_calls, down_calls = [], []
    ok, info = lc.cleanup(
        compose_stop_fn=lambda: (stop_calls.append("stop"), CommandResult(0, "", ""))[1],
        compose_down_v_fn=lambda: (down_calls.append("down -v"), CommandResult(0, "", ""))[1],
    )
    assert ok is False, info
    assert len(stop_calls) == 1
    assert len(down_calls) == 0, "down -v MUST NOT run when DB inspect fails"
    assert owned.work_dir.is_dir(), "work_dir MUST be preserved when DB inspect fails"
    assert info["db_inspect_exit_code"] == 1
    assert info["db_stop_verified"] is False and info["scene_preserved"] is True
    return {
        "name": "p2_db_status_check_failed",
        "status": "PASSED",
        "cleanup_ok": ok,
        "stop_calls": len(stop_calls),
        "down_v_calls": len(down_calls),
        "work_dir_preserved": owned.work_dir.is_dir(),
        "info": info,
    }


def run_case_normal_exit_0_control(sandbox: Path) -> dict:
    """Control: Ownership valid + stop rc 0 + inspect exact false|exited|0 -> cleans up and returns True."""
    mock = MockDocker(
        containers_before_cleanup="owned-db-cid-ok\n",
        db_inspect_rc=0,
        db_inspect_stdout="false|exited|0\n",
        running_after_stop="",
        residual_after_down="",
    )
    out_dir = sandbox / "out-ctrl"
    base_tmp = sandbox / "tmp-ctrl"
    lc = IsolatedLifecycle(base_tmp_dir=base_tmp, output_dir=out_dir, runner=mock.run, docker_prefix=["docker"])
    owned = lc.allocate_exclusive()
    lc.record_created_container("owned-db-cid-ok", is_db=True)
    mock.record_infra(lc)
    external_evidence = out_dir / "evidence.json"
    external_evidence.write_text('{"kept": true}\n', encoding="ascii")

    stop_calls, down_calls = [], []
    ok, info = lc.cleanup(
        compose_stop_fn=lambda: (stop_calls.append("stop"), CommandResult(0, "", ""))[1],
        compose_down_v_fn=lambda: (down_calls.append("down -v"), CommandResult(0, "", ""))[1],
    )
    assert ok is True, info
    assert len(stop_calls) == 1 and len(down_calls) == 1
    assert not owned.work_dir.exists(), "Owned work_dir MUST be deleted after verified clean exit 0"
    assert external_evidence.is_file(), "External output_dir MUST remain intact"
    assert info["ownership_verified"] and info["db_stop_verified"] and info["work_dir_deleted"]
    assert info["ownership_reverified_before_down"]
    return {
        "name": "normal_exit_0_control",
        "status": "PASSED",
        "cleanup_ok": ok,
        "stop_calls": len(stop_calls),
        "down_v_calls": len(down_calls),
        "work_dir_deleted": not owned.work_dir.exists(),
        "external_output_intact": external_evidence.is_file(),
        "info": info,
    }


def run_case_p1_network_mismatch(sandbox: Path, *, after_stop: bool) -> dict:
    phase = "before_down" if after_stop else "before_stop"
    variants = [("unregistered", "p1.verify_networks_label",
                 CommandResult(0, f"{OWNED_NETWORK_ID}\n{FOREIGN_NETWORK_ID}\n", ""))]
    if not after_stop:
        variants.extend([
            ("same_name_different_id", "p1.verify_networks_name", CommandResult(0, FOREIGN_NETWORK_ID, "")),
            ("wrong_project_label", "p1.verify_network_identity", CommandResult(
                0, f"{OWNED_NETWORK_ID}|mock-network-test_default|foreign-project", "")),
            ("query_failed", "p1.verify_networks_name", CommandResult(1, "", "network query failed")),
            ("foreign_network_attached", "p1.verify_container_networks",
             CommandResult(0, f"{OWNED_NETWORK_ID} {FOREIGN_NETWORK_ID}\n", "")),
        ])
    results = []
    for variant, label, reply in variants:
        mock = MockDocker(containers_before_cleanup="owned-db-cid\n")
        lc = IsolatedLifecycle(
            base_tmp_dir=sandbox / f"tmp-{phase}-{variant}",
            output_dir=sandbox / f"out-{phase}-{variant}",
            runner=mock.run, docker_prefix=["docker"], project_override="mock-network-test",
        )
        owned = lc.allocate_exclusive()
        lc.record_created_container("owned-db-cid", is_db=True)
        mock.record_infra(lc)
        marker = owned.work_dir / "keep.txt"
        marker.write_text("preserve\n", encoding="ascii")
        stop_calls, down_calls = [], []

        def stop() -> CommandResult:
            stop_calls.append("stop")
            mock.network_fault[label] = reply
            return CommandResult(0, "", "")

        if not after_stop:
            mock.network_fault[label] = reply
            try:
                lc.verify_before_stop()
            except OwnershipError:
                pass
            else:
                raise AssertionError("API-only stop guard allowed an unowned network")
        ok, info = lc.cleanup(
            compose_stop_fn=stop,
            compose_down_v_fn=lambda: (down_calls.append("down -v"), CommandResult(0, "", ""))[1],
        )
        assert not ok and info["scene_preserved"], info
        assert info["db_stop_verified"] == after_stop and len(stop_calls) == int(after_stop)
        assert not down_calls and not info["work_dir_deleted"] and marker.is_file()
        assert "network" in info["error"].lower(), info
        results.append({
            "variant": variant, "cleanup_exit_code": 1, "stop_calls": len(stop_calls), "down_v_calls": len(down_calls),
            "work_dir_preserved": marker.is_file(), "info": info,
        })
    return {"name": f"p1_unowned_network_{phase}", "status": "PASSED", "variants": results}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--report-out", type=Path, required=True)
    args = parser.parse_args()

    sandbox = Path(tempfile.mkdtemp(prefix="qingshi-lifecycle-reg-"))
    try:
        cases = [
            run_case_p1_existing_compose_preflight(sandbox),
            run_case_p1_unowned_container_before_cleanup(sandbox),
            run_case_p1_path_alias_to_existing_dir(sandbox),
            run_case_p2_db_exit_137(sandbox),
            run_case_p2_db_status_check_failed(sandbox),
            run_case_normal_exit_0_control(sandbox),
            run_case_p1_network_mismatch(sandbox, after_stop=False),
            run_case_p1_network_mismatch(sandbox, after_stop=True),
        ]
        # Redact ephemeral sandbox path for clean deterministic evidence
        raw_report = json.dumps(
            {
                "suite": "p1_p2_lifecycle_regressions",
                "total": len(cases),
                "passed": sum(1 for c in cases if c["status"] == "PASSED"),
                "failed": sum(1 for c in cases if c["status"] != "PASSED"),
                "cases": cases,
            },
            indent=2,
            ensure_ascii=False,
        )
        sanitized = raw_report.replace(os.path.realpath(str(sandbox)), "<REGRESSION_SANDBOX>").replace(
            str(sandbox), "<REGRESSION_SANDBOX>"
        )
        args.report_out.parent.mkdir(parents=True, exist_ok=True)
        args.report_out.write_text(sanitized + "\n", encoding="utf-8")
        for c in cases:
            print(f"PASS {c['name']}")
        print(f"LIFECYCLE_REGRESSIONS_OK ({len(cases)}/{len(cases)})")
        return 0
    finally:
        shutil.rmtree(sandbox, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
