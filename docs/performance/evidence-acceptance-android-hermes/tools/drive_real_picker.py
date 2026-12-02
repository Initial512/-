#!/usr/bin/env python3
"""Drive the real Android Photo Picker without archiving other gallery photos or timestamps."""
import argparse
import datetime as dt
import json
import re
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
from pathlib import Path

RUNNER = "expo.modules.phototemp.test/androidx.test.runner.AndroidJUnitRunner"
CLASS = "expo.modules.phototemp.PhotoPickerRealDeviceTest"
PICKER = "com.android.providers.media.module/com.android.providers.media.photopicker.PhotoPickerActivity"


class Driver:
    def __init__(self, serial: str, out: Path):
        self.adb = ["adb", "-s", serial]
        self.out = out
        self.events = []

    def run(self, *args: str, check: bool = True) -> str:
        result = subprocess.run(self.adb + list(args), text=True, capture_output=True)
        if check and result.returncode:
            raise RuntimeError(result.stderr or result.stdout)
        return result.stdout

    def mark(self, event: str, **fields):
        self.events.append({"at": dt.datetime.now(dt.timezone.utc).isoformat(), "event": event, **fields})

    def focus(self) -> str:
        text = self.run("shell", "dumpsys", "window")
        match = re.search(r"mCurrentFocus=Window\{[^ ]+ [^ ]+ ([^}]+)\}", text)
        return match.group(1) if match else ""

    def wait_focus(self, needle: str, timeout: float = 25):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            current = self.focus()
            if needle in current:
                self.mark("focus", component=current)
                return
            time.sleep(0.25)
        raise TimeoutError(f"focus did not reach {needle}; current={self.focus()}")

    def wait_log(self, event: str, timeout: float = 30):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            text = self.run("logcat", "-d", "-s", "AcceptPicker:I")
            if f'"event":"{event}"' in text:
                self.mark("test_event", name=event)
                return text
            time.sleep(0.25)
        raise TimeoutError(f"missing AcceptPicker event {event}")

    def latest_photo(self):
        self.run("shell", "uiautomator", "dump", "/sdcard/acceptance-picker.xml")
        with tempfile.TemporaryDirectory(prefix="accept-picker-") as directory:
            target = Path(directory) / "window.xml"
            self.run("pull", "/sdcard/acceptance-picker.xml", str(target))
            root = ET.parse(target).getroot()
        candidates = []
        for node in root.iter("node"):
            if (node.attrib.get("package") == "com.android.providers.media.module"
                    and node.attrib.get("clickable") == "true"
                    and node.attrib.get("content-desc", "").startswith("拍摄于")):
                x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.attrib["bounds"]))
                candidates.append((y1, x1, (x1 + x2) // 2, (y1 + y2) // 2))
        if not candidates:
            raise RuntimeError("no real photo thumbnail found")
        _, _, x, y = sorted(candidates)[0]
        self.mark("latest_photo_control", x=x, y=y, count=len(candidates))
        return x, y

    def select_latest(self):
        x, y = self.latest_photo()
        self.run("shell", "input", "tap", str(x), str(y))
        self.mark("tap_latest_photo")

    def cancel(self):
        self.run("shell", "uiautomator", "dump", "/sdcard/acceptance-picker.xml")
        with tempfile.TemporaryDirectory(prefix="accept-picker-") as directory:
            target = Path(directory) / "window.xml"
            self.run("pull", "/sdcard/acceptance-picker.xml", str(target))
            root = ET.parse(target).getroot()
        for node in root.iter("node"):
            if node.attrib.get("content-desc") == "取消" and node.attrib.get("clickable") == "true":
                x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.attrib["bounds"]))
                x, y = (x1 + x2) // 2, (y1 + y2) // 2
                self.run("shell", "input", "tap", str(x), str(y))
                self.mark("tap_system_cancel", x=x, y=y)
                return
        raise RuntimeError("system cancel control not found")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["select", "cancel", "missing", "recreate"])
    parser.add_argument("--serial", default="9bf4704")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    driver = Driver(args.serial, args.out)
    started = time.monotonic()
    driver.run("shell", "appops", "set", "expo.modules.phototemp.test", "10021", "allow")
    driver.run("logcat", "-c")
    command = driver.adb + ["shell", "am", "instrument", "-w", "-r", "-e", "class", CLASS,
                            "-e", "action", args.action, RUNNER]
    process = subprocess.Popen(command, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    failed = None
    try:
        driver.wait_focus(PICKER)
        if args.action == "cancel":
            driver.cancel()
        elif args.action == "select":
            driver.select_latest()
        elif args.action == "missing":
            # The first selection is real; only its host callback is deliberately dropped.
            driver.select_latest()
            driver.wait_log("await_retry_selection", timeout=35)
            driver.wait_focus(PICKER)
            driver.select_latest()
        else:
            # Leave the first picker open while recreate begins, then dismiss that external UI so
            # the recreated host can resume and open a genuinely new picker request.
            driver.wait_log("await_activity_recreate")
            # Dismiss the first real picker during the test's 1.5 s pre-recreation window.
            # A later BACK would cancel the retry opened by the recreated activity instead.
            time.sleep(0.2)
            driver.run("shell", "input", "keyevent", "KEYCODE_BACK")
            driver.mark("dismiss_picker_during_recreate")
            driver.wait_log("await_retry_selection", timeout=35)
            driver.wait_focus(PICKER)
            driver.select_latest()
        output, _ = process.communicate(timeout=100)
    except Exception as error:
        failed = f"{type(error).__name__}: {error}"
        driver.run("shell", "am", "force-stop", "expo.modules.phototemp.test", check=False)
        output, _ = process.communicate(timeout=15)
    logcat = driver.run("logcat", "-d", "-v", "epoch", "-s", "AcceptPicker:I", check=False)
    (args.out / f"{args.action}-instrument.txt").write_text(output)
    (args.out / f"{args.action}-logcat.txt").write_text(logcat)
    passed = not failed and "OK (1 test)" in output and "INSTRUMENTATION_CODE: -1" in output
    summary = {"action": args.action, "status": "passed" if passed else "failed", "error": failed,
               "durationSeconds": round(time.monotonic() - started, 3), "driverEvents": driver.events,
               "realPickerComponent": PICKER, "personalGalleryArtifactsArchived": False}
    (args.out / f"{args.action}-driver.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(summary, ensure_ascii=False))
    raise SystemExit(0 if passed else 1)


if __name__ == "__main__":
    main()
