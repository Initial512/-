#!/usr/bin/env bash
# Resolve the root, HK and HK release Compose stacks with `docker compose config`
# for BEFORE and AFTER, once with backend/.env.example and once with an env file
# that overrides all four API settings, then compare.
# Usage: [DOCKER=docker] [PYTHON=python3] [BEFORE=<sha>] [AFTER=<sha>] \
#        ./verify_compose.sh <new_output_dir>
# The output directory may be relative to the current directory or absolute.
# Exit codes: 0 match; 1 a config command failed or the comparison did not
# match; 2 usage error or the output directory already exists.
set -uo pipefail

here=$(cd -P -- "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel)
docker=$(command -v "${DOCKER:-docker}") || { echo "docker CLI not found" >&2; exit 2; }
python=$(command -v "${PYTHON:-python3}") || exit 2
before=$(git -C "$repo" rev-parse --verify "${BEFORE:-466eab0a7e86ffe9b6775edfca5d85a06a5f20b1}^{commit}") || exit 2
after=$(git -C "$repo" rev-parse --verify "${AFTER:-HEAD}^{commit}") || exit 2
out=${1:-}
[[ -n $out ]] || { echo "usage: verify_compose.sh <new_output_dir>" >&2; exit 2; }
[[ -e $out || -L $out ]] && { echo "output directory must be new: $out" >&2; exit 2; }
mkdir -p "$out" || exit 2
# Compose runs from the temporary checkout, so --env-file needs an absolute path.
out=$(cd -P -- "$out" && pwd -P) || exit 2
lab=$(mktemp -d "${TMPDIR:-/tmp}/p128c.XXXXXX") || exit 2
trap 'rm -rf -- "$lab"' EXIT

image="registry.example.invalid/qingshi@sha256:$(printf '0%.0s' {1..64})"
{ git -C "$repo" show "$after:backend/.env.example"; echo "QINGSHI_IMAGE_REF=$image"; } \
    >"$out/default.env"
{
    cat "$out/default.env"
    echo "PEER_BODY_CONCURRENCY=48"
    echo "PREAUTH_CONCURRENCY=16"
    echo "DB_POOL_SIZE=12"
    echo "DB_MAX_OVERFLOW=6"
} >"$out/override.env"

stacks=(
    "root|compose.yaml"
    "hk|compose.yaml ops/hk/compose.yaml"
    "release|compose.yaml ops/hk/compose.yaml ops/hk/compose.release.yaml"
)
result=0
{
    echo "before=$before"
    echo "after=$after"
    echo "docker=$("$docker" --version)"
    echo "compose=$("$docker" compose version)"
} >"$out/environment.txt"
envs=(PATH="$PATH" HOME="$HOME")
[[ -n ${DOCKER_CONFIG:-} ]] && envs+=(DOCKER_CONFIG="$DOCKER_CONFIG")
for side in before after; do
    sha=$before
    [[ $side == after ]] && sha=$after
    # Both sides resolve from the same path, so absolute paths compare equal.
    rm -rf -- "$lab/tree"
    mkdir "$lab/tree"
    git -C "$repo" archive -o "$lab/$side.tar" "$sha" backend || exit 1
    tar -xf "$lab/$side.tar" -C "$lab/tree" || exit 1
    for stack in "${stacks[@]}"; do
        IFS='|' read -r name files <<<"$stack"
        flags=()
        for file in $files; do flags+=(-f "$file"); done
        for envname in default override; do
            (cd "$lab/tree/backend" && env -i "${envs[@]}" \
                "$docker" compose --project-name p128check --env-file "$out/$envname.env" \
                "${flags[@]}" config --format json) \
                >"$out/$side-$name-$envname.json" 2>"$out/$side-$name-$envname.err"
            rc=$?
            printf 'docker compose --env-file %s.env %s config --format json  # %s: exit %s\n' \
                "$envname" "${flags[*]}" "$side" "$rc" | tee -a "$out/commands.txt"
            [[ $rc == 0 ]] || result=1
        done
    done
done
[[ $result == 0 ]] || { echo "a config command failed" >&2; exit 1; }

"$python" - "$out" <<'EOF' | tee "$out/comparison.txt"
import copy
import json
import sys
from pathlib import Path

KEYS = ("PEER_BODY_CONCURRENCY", "PREAUTH_CONCURRENCY", "DB_POOL_SIZE", "DB_MAX_OVERFLOW")
EXPECTED = {"default": ("32", "32", "10", "10"), "override": ("48", "16", "12", "6")}
out = Path(sys.argv[1])
ok = True
for stack in ("root", "hk", "release"):
    for env in ("default", "override"):
        old = json.loads((out / f"before-{stack}-{env}.json").read_text())
        new = json.loads((out / f"after-{stack}-{env}.json").read_text())
        api = new["services"]["api"]
        values = tuple(api["environment"].get(key) for key in KEYS)
        rest = copy.deepcopy(new)
        for key in KEYS:
            rest["services"]["api"]["environment"].pop(key, None)
        leaked = sorted(
            name for name, service in new["services"].items()
            if name != "api" and any(key in service.get("environment", {}) for key in KEYS)
        )
        same = rest == old
        good = values == EXPECTED[env] and same and not leaked
        ok &= good
        print(f"{'ok  ' if good else 'FAIL'} {stack:7} {env:8} api={'/'.join(map(str, values))}"
              f" rest_unchanged={same} other_services_with_keys={leaked or '-'}")
        print(f"     api entrypoint={api.get('entrypoint')} command={api.get('command')}")
        print(f"     default network ipam={new.get('networks', {}).get('default', {}).get('ipam', {}).get('config')}")
sys.exit(0 if ok else 1)
EOF
result=${PIPESTATUS[0]}
echo "exit=$result" | tee -a "$out/comparison.txt"
exit $result
