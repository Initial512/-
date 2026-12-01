#!/usr/bin/env bash
# Measure photo upload capacity on an isolated PostgreSQL 17 (Unix socket only,
# no TCP listener), against a `git archive` of CODE, so the tree under test is
# exactly that commit whatever the working tree holds.
#
# Usage: PGBIN=<dir with initdb/pg_ctl/psql/postgres> PYTHON=<python with backend deps> \
#        [CODE=<sha>] ./run.sh NEW_OUTPUT_DIR [SCENARIO ...]
#
# Without SCENARIO arguments the full matrix of measure_photo_upload.py runs.
# Exit 0 when all scenarios pass and PostgreSQL shuts down. Exit 1 on a
# fixture, migration or measurement failure, including failed scenario checks,
# or a shutdown failure. Exit 2 on missing arguments or an invalid output
# or TMPDIR path. The archived results are refused for either path.
# A failed stop retains the lab.
set -euo pipefail

refuse_path() {
    echo "$1" >&2
    exit 2
}

# Directory identity also catches aliases on case-insensitive filesystems.
check_archive_ancestors() {
    local dir=$1 target=$2
    while [[ $dir != / ]]; do
        [[ ! $dir -ef $here/results ]] || refuse_path "refusing to write into the archived results: $target"
        dir=$(dirname "$dir")
    done
}

# Resolve the existing ancestor and append only ordinary, missing components.
physical_output() {
    local target=$1 probe=$1 tail="" name dir out
    while [[ ! -e $probe && ! -L $probe ]]; do
        name=$(basename "$probe")
        [[ $name != . && $name != .. ]] || refuse_path "cannot resolve output path: $target"
        tail="/$name$tail"
        probe=$(dirname "$probe")
    done
    [[ -d $probe ]] || refuse_path "output parent is not a directory: $probe"
    dir=$(cd -P -- "$probe" 2>/dev/null && pwd -P) || refuse_path "cannot resolve output path: $probe"
    out="${dir%/}$tail"
    [[ $out/ != "$here/results/"* ]] || refuse_path "refusing to write into the archived results: $target"
    check_archive_ancestors "$dir" "$target"
    [[ -n $tail ]] || refuse_path "output directory must be new: $target"
    printf '%s\n' "$out"
}

[[ $# -ge 1 ]] || { echo "usage: $0 NEW_OUTPUT_DIR [SCENARIO ...]" >&2; exit 2; }
here=$(cd -P -- "$(dirname "$0")" && pwd -P)
out=$1
shift
[[ $out == /* ]] || out="$PWD/$out"
out=$(physical_output "$out")
temp_parent=${TMPDIR:-/tmp}
[[ $temp_parent == /* ]] || temp_parent="$PWD/$temp_parent"
temp_parent=$(cd -P -- "$temp_parent" 2>/dev/null && pwd -P) || refuse_path "cannot resolve TMPDIR: ${TMPDIR:-/tmp}"
check_archive_ancestors "$temp_parent" "TMPDIR=${TMPDIR:-/tmp}"
export TMPDIR="$temp_parent"
repo=$(git -C "$here" rev-parse --show-toplevel)
pgbin=$(cd "${PGBIN:?set PGBIN}" && pwd)
python=$(command -v "${PYTHON:?set PYTHON}")
code=$(git -C "$repo" rev-parse --verify "${CODE:-39eff7d5c8fab92c186e4884a10d2662f82d7058}^{commit}")
harness=$(git -C "$repo" rev-parse HEAD)
# Uncommitted changes to the harness itself (results/ excluded), counted before the run.
harness_dirty=$(git -C "$here" status --porcelain -- . ':(exclude)results' | wc -l | tr -d ' ')
mkdir -p "$(dirname "$out")"
mkdir "$out" || refuse_path "cannot create new output directory: $out"
lab=$(mktemp -d "${temp_parent%/}/photo-cap.XXXXXX")

pg() {
    local executable=$1
    shift
    env -i PATH="$PATH" LC_ALL=C "$pgbin/$executable" "$@"
}

cleanup() {
    local status=$? stop_log="$lab/pg_ctl-stop.log"
    if [[ -s "$lab/data/postmaster.pid" ]]; then
        if ! pg pg_ctl -D "$lab/data" -m fast -w stop >"$stop_log" 2>&1; then
            printf 'PostgreSQL stop failed.\nData directory: %s\nStop log: %s\n' "$lab/data" "$stop_log" >&2
            exit "$((status == 0 ? 1 : status))"
        fi
    fi
    rm -rf -- "$lab"
}
trap cleanup EXIT
ulimit -n 4096

started=$(date '+%Y-%m-%dT%H:%M:%S%z')
pg initdb -D "$lab/data" -U bench -A trust --no-locale --encoding=UTF8 >/dev/null
pg pg_ctl -D "$lab/data" -l "$lab/postgres.log" \
    -o "-h '' -k '$lab' -p 5432 -c unix_socket_permissions=0700" -w start >/dev/null

mkdir "$lab/code"
git -C "$repo" archive -o "$lab/code.tar" "$code" backend
tar -xf "$lab/code.tar" -C "$lab/code"
backend="$lab/code/backend"

"$python" "$here/make_fixtures.py" --check "$here/fixtures" >"$out/fixtures-check.txt" \
    || { cat "$out/fixtures-check.txt" >&2; exit 1; }

pg psql -h "$lab" -U bench -d postgres -qc "CREATE DATABASE photo_template"
(cd "$backend" && env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONPATH=. \
    PYTHONDONTWRITEBYTECODE=1 ENVIRONMENT=test PROVIDER=mock \
    AUTH_PEPPER=isolated-synthetic-photo-bench-pepper-0000 \
    DATABASE_URL="postgresql+psycopg://bench@/photo_template?host=$lab&port=5432" \
    "$python" -m alembic upgrade head >/dev/null 2>"$lab/alembic.err") \
    || { echo "migration failed" >&2; tail -20 "$lab/alembic.err" >&2; exit 1; }
version=$(pg psql -h "$lab" -U bench -d photo_template -Atc "SELECT version_num FROM alembic_version")
[[ $version == 0020 ]] || { echo "unexpected alembic head: $version" >&2; exit 1; }

(cd "$backend" && env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONPATH=. \
    PYTHONDONTWRITEBYTECODE=1 \
    "$python" "$here/measure_photo_upload.py" --pg-host "$lab" --pg-user bench \
    --template photo_template --lab "$lab" --fixtures "$here/fixtures" --out "$out" "$@" \
    2>"$lab/measure.err" | tee "$out/progress.txt") \
    || { tail -40 "$lab/measure.err" >&2; exit 1; }

{
    echo "code=$code"
    echo "harness=$harness uncommitted_harness_files=$harness_dirty"
    for file in make_fixtures.py serve.py measure_photo_upload.py run.sh summarize.py aggregate.py; do
        echo "sha256 $file $(shasum -a 256 "$here/$file" | cut -d' ' -f1)"
    done
    echo "alembic=$version"
    echo "started=$started"
    echo "finished=$(date '+%Y-%m-%dT%H:%M:%S%z')"
    echo "os=$(uname -srm)"
    [[ $(uname) == Darwin ]] && echo "macos=$(sw_vers -productVersion)"
    echo "cpu=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || uname -p) cores=$(getconf _NPROCESSORS_ONLN)"
    echo "memory_bytes=$(sysctl -n hw.memsize 2>/dev/null || true)"
    echo "postgres=$("$pgbin/postgres" --version)"
    for setting in max_connections shared_buffers fsync synchronous_commit wal_sync_method; do
        echo "pg.$setting=$(pg psql -h "$lab" -U bench -d postgres -Atc "SHOW $setting")"
    done
    "$python" -c "import sys, sqlalchemy, psycopg, fastapi, starlette, uvicorn, h11, PIL, cryptography; print(f'python={sys.version.split()[0]}'); print(f'sqlalchemy={sqlalchemy.__version__}'); print(f'psycopg={psycopg.__version__}'); print(f'fastapi={fastapi.__version__}'); print(f'starlette={starlette.__version__}'); print(f'uvicorn={uvicorn.__version__}'); print(f'h11={h11.__version__}'); print(f'pillow={PIL.__version__}'); print(f'cryptography={cryptography.__version__}')"
    echo "container_runtime=$(command -v docker || command -v podman || echo none)"
} >"$out/environment.txt"

"$python" "$here/summarize.py" "$out" >"$out/summary.md"
echo "results: $out"
