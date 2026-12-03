"""Drive only the installed K60 user-11 diagnostic and archive each attempt."""

import argparse
import contextlib
import json
import re
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

PACKAGE = "com.aihealth.mvp.framediag"
MOCK = "http://127.0.0.1:39141"
CASES = {
    "hardware-back-verified": ("camera", "back", "水饺"),
    "camera-fast": ("camera", "fast", "米饭"),
    "album-fast": ("album", "fast", "面条"),
    "camera-slow": ("camera", "slow", "燕麦"),
    "album-slow": ("album", "slow", "南瓜"),
    "rate-limited": ("camera", "rate", "青菜"),
    "provider-timeout": ("album", "timeout", "青菜"),
}


def host_clock():
    return {
        "host_mono_ms": time.monotonic_ns() / 1e6,
        "host_wall_ms": time.time_ns() // 1_000_000,
    }


def mock(path, data=None):
    request = urllib.request.Request(MOCK + "/_diag/" + path)
    if data is not None:
        request.add_header("Content-Type", "application/json")
        request.data = json.dumps(data).encode()
    return json.load(opener.open(request, timeout=4))


def event(phase, **fields):
    row = {"label": label, "phase": phase, **host_clock(), **fields}
    print(json.dumps(row, ensure_ascii=False), flush=True)
    with (evidence / "device-actions.jsonl").open("a") as log:
        log.write(json.dumps(row, ensure_ascii=False) + "\n")


def adb(*args):
    call = subprocess.run(
        ["adb", "-s", serial, *args],
        text=True,
        capture_output=True,
        timeout=30,
        check=True,
    )
    return call.stdout


def shell(*args):
    return adb("shell", *args)


def top():
    # Read the top activity name only. Never dump other users' window hierarchies.
    flags = shell("dumpsys activity activities | grep topResumedActivity | tail -1")
    return flags.strip()


def nodes():
    output = adb("exec-out", "uiautomator", "dump", "/dev/tty")
    start, end = output.find("<?xml"), output.rfind("</hierarchy>")
    if start == -1 or end == -1:
        return []
    return list(ET.fromstring(output[start : end + len("</hierarchy>")]).iter("node"))


def match(node, name):
    return name in (node.get("text"), node.get("content-desc"))


def wait_node(predicate, seconds=13):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        hit = next((node for node in nodes() if predicate(node)), None)
        if hit is not None:
            return hit
        time.sleep(0.15)
    raise TimeoutError("Expected UI element did not appear")


def find(name, seconds=13):
    return wait_node(
        lambda n: match(n, name)
        and n.get("package") == PACKAGE
        and n.get("enabled") != "false",
        seconds,
    )


def center(node):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
    return ((x1 + x2) // 2, (y1 + y2) // 2)


def tap_xy(point):
    shell("input", "tap", *map(str, point))


def tap_node(node):
    tap_xy(center(node))


def tap(name, seconds=13):
    tap_node(find(name, seconds))


def archive_page(name):
    path = evidence / f"{label}-{name}.xml"
    path.write_text(adb("exec-out", "uiautomator", "dump", "/dev/tty"))
    event("visible", page=name, foreground=top())


def capture(name):
    path = evidence / f"{label}-{name}.png"
    with path.open("wb") as output:
        subprocess.run(
            ["adb", "-s", serial, "exec-out", "screencap", "-p"],
            stdout=output,
            check=True,
            timeout=4,
        )
    return path


def screen_words(path):
    output = subprocess.check_output(
        [media.parent / "screen-ocr", path], text=True, timeout=8
    )
    return json.loads(output)


def word(words, name):
    return next((row for row in words if name in row["text"].replace(" ", "")), None)


def snapshot_logs():
    raw = adb(
        "logcat",
        "-d",
        f"--pid={pid}",
        "-v",
        "epoch",
        "-s",
        "ReactNativeJS:I",
        "QingshiFrameDiag:I",
    )
    archive = evidence / "diagnostic-logcat.txt"
    lines = archive.read_text().splitlines() if archive.exists() else []
    seen = Counter(lines)
    for line in raw.splitlines():
        if seen[line]:
            seen[line] -= 1
        else:
            lines.append(line)
    archive.write_text("".join(line + "\n" for line in lines))
    traces = []
    for line in lines:
        for tag in ("FRAME_DIAG_TIMING", "FRAME_DIAG_FIXTURE", "FRAME_DIAG_POLICY"):
            if tag + " " in line:
                detail = line.split(tag + " ", 1)[1]
                try:
                    row = json.loads(detail)
                except json.JSONDecodeError:
                    traces.append(
                        {"tag": "invalid_json", "source_tag": tag, "line": line}
                    )
                else:
                    traces.append({"tag": tag, "logcat_epoch": line.split()[0], **row})
    (evidence / "device-events.jsonl").write_text(
        "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in traces)
    )
    return traces


def wait_until(test, seconds=12):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if found := test():
            return found
        time.sleep(0.16)
    raise TimeoutError("Expected diagnostic event did not occur")


@contextlib.contextmanager
def recording():
    remote = f"/data/local/tmp/qingshi-frame-{label}-{time.time_ns()}.mp4"
    local = media / f"{label}.mp4"
    command = f"screenrecord --size 720x1600 --bit-rate 2400000 --time-limit 48 {remote} & echo $!; wait"
    with subprocess.Popen(
        ["adb", "-s", serial, "shell", command], text=True, stdout=subprocess.PIPE
    ) as process:
        recorder = process.stdout.readline().strip()
        assert recorder.isnumeric(), recorder
        event("record_start", recording=local.name)
        time.sleep(0.45)
        try:
            yield
        finally:
            subprocess.run(
                ["adb", "-s", serial, "shell", "kill", "-2", recorder],
                check=False,
                timeout=5,
                capture_output=True,
            )
            process.wait(timeout=10)
            adb("pull", remote, str(local))
            shell("rm", remote)
            event("record_saved", recording=local.name, bytes=local.stat().st_size)


def select_fixture_in_picker():
    photos = wait_node(
        lambda n: "providers.media" in n.get("package", "")
        and n.get("content-desc") == "照片",
        10,
    )
    if photos.get("selected") != "true":
        tap_node(photos)
    # The diagnostic publishes the fixed input as the most recent system photo.
    # The APK checks the selected bytes against the fixture digest before queuing.
    return wait_node(
        lambda n: "providers.media" in n.get("package", "")
        and n.get("clickable") == "true"
        and n.get("content-desc", "").startswith("拍摄于")
    )


def prime_case(mode):
    # The camera and pending-meal animations can prevent uiautomator from finding idle.
    assert shell("wm", "size").strip().endswith("1440x3200")
    if mode == "back":
        tap_xy((455, 3060))
        time.sleep(0.35)
        assert word(screen_words(capture("pre-records")), "从相册补记")
    tap_xy((720, 3060))
    time.sleep(1.2)
    if source == "camera":
        return (720, 2870)
    tap_xy((1272, 2870))
    return center(select_fixture_in_picker())


def run_case(mode, food):
    assert shell("am", "get-current-user").strip() == "11"
    trigger = prime_case(mode)
    mock("arm", {"label": label, "mode": mode, "food": food})
    if source == "album":
        event("trigger", source=source, mode=mode)
        tap_xy(trigger)
        # Begin capture when the App regains focus, after the system photo grid.
        wait_until(lambda: PACKAGE in top(), 5)
    with recording():
        if source == "camera":
            event("trigger", source=source, mode=mode)
            tap_xy(trigger)
        plan = wait_until(
            lambda: (
                value
                if (value := mock("status/" + label)).get("operation_id")
                else None
            )
        )
        operation = plan["operation_id"]

        def trace(phase):
            return next(
                (
                    r
                    for r in snapshot_logs()
                    if r.get("operationId") == operation and r.get("phase") == phase
                ),
                None,
            )

        progress = wait_until(lambda: trace("progress_frame"))
        event(
            "progress_observed",
            attemptId=progress["attemptId"],
            operationId=operation,
            at=progress["at"],
        )
        if mode == "back":
            wait_until(lambda: mock("status/" + label)["get_held"])
            assert PACKAGE in top()
            shell("input", "keyevent", "KEYCODE_BACK")
            event("hardware_back_sent", operationId=operation)
            left = wait_until(lambda: trace("outcome"), 4)
            assert left["outcome"] == "left_page" and left["reason"] == "back"
            returned = capture("after-back-before-release")
            mock("release", {"label": label})
            assert word(screen_words(returned), "从相册补记")
            event(
                "returned_to_records",
                operationId=operation,
                outcome=left["outcome"],
                at=left["at"],
                snapshot=returned.name,
            )
            persisted = wait_until(lambda: trace("persisted"))
            event("persisted_after_back", operationId=operation, at=persisted["at"])
            time.sleep(10)
            row = word(screen_words(capture("ready-to-reopen")), food)
            assert row, "The saved Mock result was not visible in Records"
            tap_xy((row["x"], row["y"]))
            time.sleep(0.55)
            reopened = capture("reopened")
            words = screen_words(reopened)
            assert word(words, "食详情") and word(words, food)
            event(
                "visible",
                page="reopened",
                foreground=top(),
                snapshot=reopened.name,
                food=food,
            )
            assert trace("result_frame") is None
        elif mode in {"rate", "timeout"}:
            failure = wait_until(lambda: trace("outcome"))
            assert failure["outcome"] == ("failed" if mode == "rate" else "timeout")
            archive_page("failure")
        else:
            result = wait_until(lambda: trace("result_frame"))
            assert progress["attemptId"] == result["attemptId"]
            find("识别结果")
            find(food)
            archive_page("result")
        time.sleep(0.7)

    snapshot_logs()
    if mode == "back":
        shell("input", "keyevent", "KEYCODE_BACK")
        time.sleep(0.35)
        tap_xy((165, 3060))
    else:
        shell("input", "keyevent", "KEYCODE_BACK")
        time.sleep(0.42)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("serial")
    parser.add_argument("label", choices=CASES)
    parser.add_argument("evidence", type=Path)
    parser.add_argument("media", type=Path)
    args = parser.parse_args()
    serial, label, evidence, media = args.serial, args.label, args.evidence, args.media
    assert not (media / f"{label}.mp4").exists()
    evidence.mkdir(parents=True, exist_ok=True)
    media.mkdir(parents=True, exist_ok=True)
    assert shell("am", "get-current-user").strip() == "11"
    assert PACKAGE in top(), "Start the diagnostic APK before driving it"
    pid = shell("pidof", PACKAGE).strip()
    assert pid.isnumeric()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    assert mock("ready") == {
        "provider": "mock",
        "allow_real_ai": False,
        "database": "sqlite",
        "outbound_connect": "denied",
    }
    policy = next(
        (row for row in snapshot_logs() if row["tag"] == "FRAME_DIAG_POLICY"), None
    )
    if policy is None:
        # logcat may age out the first launch before all device cases finish.
        startup = (evidence / "device-preflight.txt").read_text().splitlines()
        (line,) = [
            entry
            for entry in startup
            if "FRAME_DIAG_POLICY " in entry and entry.split()[2] == pid
        ]
        policy = json.loads(line.split("FRAME_DIAG_POLICY ", 1)[1])
    assert (
        policy["applicationId"] == PACKAGE
        and policy["mockOrigin"] == MOCK
        and policy["externalOriginRejectedBeforeFetch"] is True
    )
    source, mode, food = CASES[label]
    run_case(mode, food)
