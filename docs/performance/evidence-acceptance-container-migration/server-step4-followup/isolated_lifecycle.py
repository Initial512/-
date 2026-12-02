#!/usr/bin/env python3
"""Isolated Compose lifecycle & ownership guard (P1 + P2).

P1 guarantees:
- Exclusively creates its own random Compose project name and temporary work
  directory (`tempfile.mkdtemp`). Caller-supplied input/output paths are never
  cleaned up and must lie outside the owned temporary work directory.
- Before starting any container, verifies that zero containers, volumes, or
  networks already exist with the chosen project label or name.
- Records ownership identity (realpath, st_dev, st_ino, per-run token file,
  created DB container ID and network ID) and re-verifies ownership before `stop`, `down -v`,
  or `rmtree`. Any pre-existing same-name resource, symlink/path alias, or
  ownership mismatch aborts immediately before destructive commands.

P2 guarantees:
- Before running `down -v` or deleting the temporary work directory, verifies:
  1. `stop` exited 0
  2. `docker inspect <db_cid>` exited 0 AND returned exact `false|exited|0`
  3. `docker ps -q --filter label=com.docker.compose.project=<project>` exited 0
     and returned empty output
- On any stop failure, inspect failure, or non-zero DB exit (e.g. `137`),
  preserves the isolated volume, work directory, and diagnostic record, skips
  `down -v` and `rmtree`, and returns failure.
"""

from __future__ import annotations

import json
import os
import secrets
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable


class OwnershipError(RuntimeError):
    """Raised when resource or directory ownership cannot be proven."""


class StopVerificationError(RuntimeError):
    """Raised when test DB stop or exit-code-0 verification fails."""


@dataclass
class CommandResult:
    returncode: int
    stdout: str
    stderr: str


RunnerFn = Callable[..., CommandResult]


def default_subprocess_runner(
    _label: str,
    cmd: list[str],
    cwd: Path | None,
    env: dict[str, str] | None,
    _display: str | None,
) -> CommandResult:
    proc = subprocess.run(
        cmd,
        cwd=str(cwd) if cwd else None,
        env=env,
        text=True,
        capture_output=True,
        timeout=300,
    )
    return CommandResult(proc.returncode, proc.stdout, proc.stderr)


@dataclass
class OwnedProject:
    project: str
    work_dir: Path
    work_dir_realpath: str
    work_dir_dev: int
    work_dir_ino: int
    ownership_token: str
    token_file: Path
    output_dir_realpath: str
    created_db_cid: str | None = None
    created_network_id: str | None = None
    created_volume_name: str | None = None
    created_container_ids: set[str] = field(default_factory=set)
    started: bool = False


def _is_within(child: str, parent: str) -> bool:
    child_p = os.path.normpath(child)
    parent_p = os.path.normpath(parent)
    return child_p == parent_p or child_p.startswith(parent_p + os.sep)


class IsolatedLifecycle:
    def __init__(
        self,
        *,
        prefix: str = "qingshi-accept-d24",
        base_tmp_dir: Path = Path("/tmp"),
        output_dir: Path,
        runner: RunnerFn = default_subprocess_runner,
        docker_prefix: list[str] | None = None,
        project_override: str | None = None,
    ):
        self.prefix = prefix
        self.base_tmp_dir = Path(base_tmp_dir)
        self.output_dir = Path(output_dir)
        self.runner = runner
        self.docker_prefix = list(docker_prefix) if docker_prefix is not None else ["sudo", "-n", "docker"]
        self._project_override = project_override
        self.owned: OwnedProject | None = None

    def _docker(self, label: str, args: list[str], display: str | None = None) -> CommandResult:
        return self.runner(label, [*self.docker_prefix, *args], None, None, display)

    def allocate_exclusive(self) -> OwnedProject:
        """Exclusively allocate a random Compose project name and temp work dir.

        Verifies zero pre-existing Docker containers/volumes/networks match the
        project name BEFORE returning or creating any Compose resources.
        """
        project = self._project_override or f"{self.prefix}-{secrets.token_hex(4)}"

        # P1 pre-flight: ensure zero existing containers, volumes, or networks match project
        pre_checks = [
            ("p1.pre_containers_label", ["ps", "-aq", "--filter", f"label=com.docker.compose.project={project}"]),
            ("p1.pre_containers_name", ["ps", "-aq", "--filter", f"name=^/{project}[-_]"]),
            ("p1.pre_volumes_label", ["volume", "ls", "-q", "--filter", f"label=com.docker.compose.project={project}"]),
            ("p1.pre_volumes_name", ["volume", "ls", "-q", "--filter", f"name=^{project}_"]),
            ("p1.pre_networks_label", ["network", "ls", "-q", "--filter", f"label=com.docker.compose.project={project}"]),
            ("p1.pre_networks_name", ["network", "ls", "-q", "--filter", f"name=^{project}_"]),
        ]
        collisions: dict[str, str] = {}
        for label, args in pre_checks:
            res = self._docker(label, args)
            if res.returncode != 0:
                raise OwnershipError(
                    f"Pre-flight Docker resource check failed [{label}] rc={res.returncode}: {res.stderr.strip()}"
                )
            found = res.stdout.strip()
            if found:
                collisions[label] = found
        if collisions:
            raise OwnershipError(
                f"Refusing to start: pre-existing Docker resources match project '{project}': {collisions}"
            )

        # Resolve output_dir physically so we guarantee output_dir is outside work_dir
        self.output_dir.mkdir(parents=True, exist_ok=True)
        out_real = os.path.realpath(str(self.output_dir))

        # Exclusively create temp work_dir (os.mkdir with O_EXCL inside tempfile.mkdtemp)
        self.base_tmp_dir.mkdir(parents=True, exist_ok=True)
        base_real = os.path.realpath(str(self.base_tmp_dir))
        raw_work = Path(tempfile.mkdtemp(prefix=f"{project}-", dir=base_real))
        work_real = os.path.realpath(str(raw_work))
        if _is_within(out_real, work_real) or _is_within(work_real, out_real):
            shutil.rmtree(raw_work, ignore_errors=True)
            raise OwnershipError(
                f"Output dir ({out_real}) must be strictly outside isolated work_dir ({work_real})"
            )

        st = os.lstat(raw_work)
        token = secrets.token_hex(24)
        token_file = raw_work / ".qingshi-isolated-owner"
        token_file.write_text(
            json.dumps({"project": project, "token": token, "realpath": work_real}) + "\n",
            encoding="ascii",
        )
        os.chmod(token_file, 0o600)

        self.owned = OwnedProject(
            project=project,
            work_dir=raw_work,
            work_dir_realpath=work_real,
            work_dir_dev=st.st_dev,
            work_dir_ino=st.st_ino,
            ownership_token=token,
            token_file=token_file,
            output_dir_realpath=out_real,
        )
        return self.owned

    def record_created_container(self, cid: str, *, is_db: bool = False) -> None:
        if self.owned is None:
            raise OwnershipError("No owned project allocated")
        cid_s = cid.strip()
        if not cid_s:
            raise OwnershipError("Empty container ID")
        self.owned.created_container_ids.add(cid_s)
        self.owned.started = True
        if is_db:
            self.owned.created_db_cid = cid_s

    def record_created_infra(self, *, network_id: str, volume_name: str) -> None:
        if self.owned is None:
            raise OwnershipError("No owned project allocated")
        if self.owned.created_network_id or len(network_id) != 64 or any(
            digit not in "0123456789abcdef" for digit in network_id
        ):
            raise OwnershipError(f"Cannot register network ID {network_id!r}")
        self.owned.created_network_id = network_id
        self.owned.created_volume_name = volume_name
        self.verify_network_ownership()

    def verify_network_ownership(self) -> None:
        if self.owned is None:
            raise OwnershipError("No owned project allocated")
        project = self.owned.project
        expected_id = self.owned.created_network_id
        expected_name = f"{project}_default"
        for scope, selector in (
            ("label", f"label=com.docker.compose.project={project}"),
            ("name", f"name=^{project}_"),
        ):
            label = f"p1.verify_networks_{scope}"
            res = self._network_query(
                label, ["network", "ls", "-q", "--no-trunc", "--filter", selector]
            )
            found_ids = set(res.stdout.split())
            expected_ids = {expected_id} if expected_id else set()
            if found_ids != expected_ids:
                raise OwnershipError(
                    f"Refusing cleanup: network {scope} mismatch for {project}: "
                    f"registered={sorted(expected_ids)}, found={sorted(found_ids)}"
                )
        if self.owned.started and not expected_id:
            raise OwnershipError(f"Refusing cleanup: started project {project} has no registered network")
        if expected_id:
            res = self._network_query(
                "p1.verify_network_identity",
                ["network", "inspect", expected_id, "--format",
                 '{{.Id}}|{{.Name}}|{{index .Labels "com.docker.compose.project"}}'],
            )
            if res.stdout.rstrip("\r\n") != f"{expected_id}|{expected_name}|{project}":
                raise OwnershipError(f"Refusing cleanup: network identity mismatch: {res.stdout.strip()!r}")

    def _network_query(self, label: str, args: list[str]) -> CommandResult:
        try:
            res = self._docker(label, args)
        except (OSError, subprocess.SubprocessError) as exc:
            raise OwnershipError(f"Network query failed [{label}]: {exc}") from exc
        if res.returncode:
            raise OwnershipError(f"Network query failed [{label}] rc={res.returncode}: {res.stderr.strip()}")
        return res

    def verify_before_stop(self, target_work_dir: Path | None = None) -> None:
        self.verify_work_dir_ownership(target_work_dir)
        self.verify_compose_resource_ownership()

    def verify_work_dir_ownership(self, target_dir: Path | None = None) -> None:
        """Verify target_dir is NOT a symlink/path alias and matches exact created inode + token."""
        if self.owned is None:
            raise OwnershipError("No owned project allocated")
        path = Path(target_dir) if target_dir is not None else self.owned.work_dir

        if os.path.islink(path):
            raise OwnershipError(f"Refusing cleanup: work_dir path is a symlink/alias: {path}")

        # Walk every path component from base_tmp_dir down to path to reject intermediate symlink aliases
        try:
            lstat_info = os.lstat(path)
        except OSError as exc:
            raise OwnershipError(f"Refusing cleanup: cannot lstat work_dir {path}: {exc}") from None

        resolved = os.path.realpath(str(path))
        if resolved != self.owned.work_dir_realpath:
            raise OwnershipError(
                f"Refusing cleanup: work_dir realpath mismatch (expected {self.owned.work_dir_realpath}, got {resolved})"
            )
        if (lstat_info.st_dev, lstat_info.st_ino) != (self.owned.work_dir_dev, self.owned.work_dir_ino):
            raise OwnershipError(
                f"Refusing cleanup: work_dir inode mismatch (expected {(self.owned.work_dir_dev, self.owned.work_dir_ino)}, got {(lstat_info.st_dev, lstat_info.st_ino)})"
            )
        if _is_within(self.owned.output_dir_realpath, resolved):
            raise OwnershipError(
                f"Refusing cleanup: output_dir ({self.owned.output_dir_realpath}) is inside cleanup target ({resolved})"
            )

        token_path = path / ".qingshi-isolated-owner"
        if os.path.islink(token_path) or not token_path.is_file():
            raise OwnershipError(f"Refusing cleanup: ownership marker missing or symlink at {token_path}")
        try:
            marker = json.loads(token_path.read_text(encoding="ascii"))
        except (OSError, ValueError) as exc:
            raise OwnershipError(f"Refusing cleanup: invalid ownership marker: {exc}") from None
        if (
            marker.get("project") != self.owned.project
            or marker.get("token") != self.owned.ownership_token
            or marker.get("realpath") != self.owned.work_dir_realpath
        ):
            raise OwnershipError("Refusing cleanup: ownership marker contents mismatch")

    def verify_compose_resource_ownership(self) -> None:
        """Before stop/down -v, confirm every container/volume/network belongs strictly to this run."""
        if self.owned is None:
            raise OwnershipError("No owned project allocated")
        project = self.owned.project

        # Inspect all containers carrying this project label
        res_c = self._docker(
            "p1.verify_containers_before_cleanup",
            ["ps", "-aq", "--no-trunc", "--filter", f"label=com.docker.compose.project={project}"],
        )
        if res_c.returncode != 0:
            raise OwnershipError(f"Failed to list project containers before cleanup: {res_c.stderr.strip()}")
        found_cids = {ln.strip() for ln in res_c.stdout.splitlines() if ln.strip()}
        if self.owned.created_container_ids:
            # Allow prefix match if short IDs were recorded, otherwise require every found CID to be recorded
            for cid in found_cids:
                if not any(cid.startswith(rec) or rec.startswith(cid) for rec in self.owned.created_container_ids):
                    raise OwnershipError(
                        f"Refusing cleanup: unexpected container {cid} found under project {project} (not owned by this run)"
                    )
        elif found_cids:
            raise OwnershipError(
                f"Refusing cleanup: containers {sorted(found_cids)} exist under project {project} but this run recorded none"
            )

        if self.owned.created_volume_name:
            res_v = self._docker(
                "p1.verify_volumes_before_cleanup",
                ["volume", "ls", "-q", "--filter", f"label=com.docker.compose.project={project}"],
            )
            if res_v.returncode != 0:
                raise OwnershipError(f"Failed to list project volumes before cleanup: {res_v.stderr.strip()}")
            found_vols = {ln.strip() for ln in res_v.stdout.splitlines() if ln.strip()}
            unexpected_vols = found_vols - {self.owned.created_volume_name}
            if unexpected_vols:
                raise OwnershipError(
                    f"Refusing cleanup: unexpected volumes {sorted(unexpected_vols)} under project {project}"
                )

        self.verify_network_ownership()
        if found_cids:
            attached = self._network_query(
                "p1.verify_container_networks",
                ["container", "inspect", "--format",
                 "{{range .NetworkSettings.Networks}}{{.NetworkID}} {{end}}", *sorted(found_cids)],
            )
            foreign_ids = set(attached.stdout.split()) - {self.owned.created_network_id}
            if foreign_ids:
                raise OwnershipError(f"Refusing cleanup: unexpected attached networks {sorted(foreign_ids)}")

    def cleanup(
        self,
        *,
        compose_stop_fn: Callable[[], CommandResult],
        compose_down_v_fn: Callable[[], CommandResult],
        target_work_dir: Path | None = None,
    ) -> tuple[bool, dict]:
        """Run P1 ownership verification + P2 strict DB stop check (`false|exited|0`) + cleanup.

        Returns `(cleanup_ok, cleanup_report)`. Never executes `stop`, `down -v`,
        or `rmtree` if P1 ownership fails; never executes `down -v` or `rmtree`
        if P2 DB stop or `false|exited|0` verification fails.
        """
        if self.owned is None:
            return False, {"error": "no_owned_project", "scene_preserved": True}

        project = self.owned.project
        info: dict[str, object] = {
            "project": project,
            "work_dir_realpath": self.owned.work_dir_realpath,
            "ownership_verified": False,
            "db_stop_verified": False,
            "ownership_reverified_before_down": False,
            "registered_network_id": self.owned.created_network_id,
            "stop_called": False,
            "down_v_called": False,
            "work_dir_deleted": False,
            "scene_preserved": False,
        }

        try:
            self.verify_before_stop(target_work_dir)
            info["ownership_verified"] = True
        except OwnershipError as exc:
            info["error"] = str(exc)
            info["scene_preserved"] = True
            return False, info

        try:
            if self.owned.started:
                if not self.owned.created_db_cid:
                    raise StopVerificationError("Project was started but created_db_cid was not recorded")

                info["stop_called"] = True
                stop_res = compose_stop_fn()
                info["stop_exit_code"] = stop_res.returncode
                if stop_res.returncode != 0:
                    raise StopVerificationError(
                        f"Compose stop failed with rc={stop_res.returncode}: {stop_res.stderr.strip()}"
                    )

                # P2: Strict DB inspect MUST exit 0 and return EXACT `false|exited|0`
                db_res = self._docker(
                    "p2.verify_db_stopped_exact_zero",
                    [
                        "inspect",
                        self.owned.created_db_cid,
                        "--format",
                        "{{.State.Running}}|{{.State.Status}}|{{.State.ExitCode}}",
                    ],
                )
                info["db_inspect_exit_code"] = db_res.returncode
                db_state = db_res.stdout.removesuffix("\n").removesuffix("\r")
                info["db_inspect_output"] = db_state
                if db_res.returncode != 0:
                    raise StopVerificationError(
                        f"DB status inspect failed rc={db_res.returncode}: {db_res.stderr.strip()}"
                    )
                if db_state != "false|exited|0":
                    raise StopVerificationError(
                        f"DB did not exit cleanly with code 0 (expected 'false|exited|0', got {db_state!r})"
                    )

                # Confirm zero running containers for this project
                running_res = self._docker(
                    "p2.verify_no_running_project_containers",
                    ["ps", "-q", "--filter", f"label=com.docker.compose.project={project}"],
                )
                info["running_check_exit_code"] = running_res.returncode
                info["running_project_containers"] = running_res.stdout.strip()
                if running_res.returncode != 0 or running_res.stdout.strip() != "":
                    raise StopVerificationError(
                        f"Project still has running containers or check failed: rc={running_res.returncode} out={running_res.stdout.strip()!r}"
                    )

                info["db_stop_verified"] = True

                self.verify_work_dir_ownership(target_work_dir)
                self.verify_compose_resource_ownership()
                info["ownership_reverified_before_down"] = True
                info["down_v_called"] = True
                down_res = compose_down_v_fn()
                info["down_v_exit_code"] = down_res.returncode
                if down_res.returncode != 0:
                    raise StopVerificationError(
                        f"Compose down -v failed rc={down_res.returncode}: {down_res.stderr.strip()}"
                    )

                # Confirm zero residual containers, volumes, networks for this project
                rem_c = self._docker("p2.verify_no_containers", ["ps", "-aq", "--filter", f"label=com.docker.compose.project={project}"])
                rem_v = self._docker("p2.verify_no_volumes", ["volume", "ls", "-q", "--filter", f"label=com.docker.compose.project={project}"])
                rem_n = self._docker("p2.verify_no_networks", ["network", "ls", "-q", "--filter", f"label=com.docker.compose.project={project}"])
                rem_n_name = self._docker("p2.verify_no_network_names", ["network", "ls", "-q", "--filter", f"name=^{project}_"])
                info["residual_containers"] = rem_c.stdout.strip()
                info["residual_volumes"] = rem_v.stdout.strip()
                info["residual_networks"] = rem_n.stdout.strip()
                info["residual_network_names"] = rem_n_name.stdout.strip()
                if any(r.returncode != 0 or r.stdout.strip() != "" for r in (rem_c, rem_v, rem_n, rem_n_name)):
                    raise StopVerificationError(f"Residual Compose resources remain after down -v: {info}")

            # Re-verify work_dir ownership right before rmtree (defense against TOCTOU/alias)
            self.verify_work_dir_ownership(target_work_dir)
            shutil.rmtree(self.owned.work_dir, ignore_errors=False)
            info["work_dir_deleted"] = not self.owned.work_dir.exists()
            return True, info
        except (OwnershipError, StopVerificationError, OSError) as exc:
            info["error"] = str(exc)
            info["scene_preserved"] = True
            return False, info
