#!/usr/bin/env bash
set -euo pipefail

repo=${REPO:-$(git -C "$(dirname "$0")" rev-parse --show-toplevel)}
python=${PYTHON:-"$repo/backend/.venv/bin/python"}
base=df5badb864b6eb3ed881702c3be6f82fc7ed800c
admission=6a525d074dee2bc355683ff84c764545a915f5b3
fixed=615d153a0cd79ffb1180dafdc0c6eae870738a93
target=$(git -C "$repo" rev-parse --verify "${1:-HEAD}^{commit}")
test_file=tests/test_recipe_admission.py
out=$(mktemp -d "${TMPDIR:-/tmp}/qingshi-p2-8-session.XXXXXXXX")
printf 'Output directory: %s\n' "$out"

git -C "$repo" merge-base --is-ancestor "$admission" "$target"
git -C "$repo" merge-base --is-ancestor "$fixed" "$target"
git -C "$repo" show "$fixed:backend/$test_file" > "$out/test_recipe_admission.py"

for entry in "baseline:$base" "admission-only:$admission" "fixed:$fixed" "integrated:$target"; do
  label=${entry%%:*}
  sha=${entry#*:}
  tree="$out/$label"
  mkdir "$tree"
  git -C "$repo" archive --format=tar --output="$tree/backend.tar" "$sha" backend
  tar -xf "$tree/backend.tar" -C "$tree"
  cp "$out/test_recipe_admission.py" "$tree/backend/$test_file"

  status=0
  (
    cd "$tree/backend"
    env -u QINGSHI_AUTH_TEST_DATABASE "$python" -m pytest -q -p no:cacheprovider \
      --tb=short --junitxml="$tree/pytest.xml" "$test_file" -k rechecks_session_after_body
  ) > "$tree/pytest.log" 2>&1 || status=$?

  "$python" - "$label" "$sha" "$status" "$tree/pytest.xml" <<'PY'
import sys
import xml.etree.ElementTree as ET

label, sha, status, path = sys.argv[1:]
cases = ET.parse(path).findall(".//testcase")
expected = {"test_recipe_rechecks_session_after_body[logout]", "test_recipe_rechecks_session_after_body[expiry]"}
if len(cases) != 2 or {case.attrib["name"] for case in cases} != expected:
    raise SystemExit(f"{label}: expected both session recheck cases")
if any(case.find("error") is not None or case.find("skipped") is not None for case in cases):
    raise SystemExit(f"{label}: test error or skip")

failures = [case.find("failure") for case in cases]
if label == "admission-only":
    if status != "1" or not all(
        failure is not None and "(202, (1, 1, 2))" in failure.get("message", "")
        for failure in failures
    ):
        raise SystemExit(f"{label}: expected 202 and 1 task, 1 reservation, 2 ledger entries in both assertions")
    result = "2 expected failures, both observed 202 / (1 task, 1 reservation, 2 ledger entries)"
else:
    if status != "0" or any(failure is not None for failure in failures):
        raise SystemExit(f"{label}: expected both cases to pass")
    result = "2 passed, 0 skipped"
print(f"{label} {sha}: {result}")
PY
done
