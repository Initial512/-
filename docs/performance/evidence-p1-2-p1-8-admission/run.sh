#!/usr/bin/env bash
# Reproduce the P1-2 / P1-8 admission and pool measurements on an isolated
# PostgreSQL (Unix socket only, no TCP listener).
# Usage: PGBIN=<dir with initdb/pg_ctl/postgres> PYTHON=<python with backend deps> \
#        [BASE=<sha>] CAND=<sha> [BENCH_ROUNDS=5] ./run.sh [new_output_dir]
# Output goes to a NEW directory (default: reruns/<UTC time>-<cand>). Exit code 2,
# with nothing written, when the target already exists, lies inside the archived
# results/ directory (matched by filesystem identity), has "." or ".." in its
# missing part, or has a non-directory where a parent should be.
# Exit code 0 when every variant was measured. Exit 1, after printing the tail of
# its error log, when a variant's migration, migration head or measurement fails.
# A failure to start the throwaway PostgreSQL exits with that command's status.
set -euo pipefail

refuse() {
    echo "$1" >&2
    exit 2
}

# True when physical directory $1, or any ancestor, is the archive directory $2.
in_archive() {
    local dir=$1
    while :; do
        [[ $dir -ef $2 ]] && return 0
        [[ $dir == / ]] && return 1
        dir=$(dirname "$dir")
    done
}

# Set $physical to the path to create for target $1, or refuse.
physical_target() {
    local target=$1 archive=$2 probe=$1 tail="" name dir
    while [[ ! -e $probe && ! -L $probe ]]; do
        name=$(basename "$probe")
        [[ $name == . || $name == .. ]] && refuse "output path must not contain . or ..: $target"
        tail="/$name$tail"
        probe=$(dirname "$probe")
    done
    if [[ -d $probe ]]; then
        dir=$(cd -P -- "$probe" 2>/dev/null && pwd -P) || refuse "cannot resolve output path: $probe"
        in_archive "$dir" "$archive" && refuse "refusing to write into the archived results: $target"
    fi
    [[ -n $tail ]] || refuse "output directory must be new: $target"
    [[ -d $probe ]] || refuse "output parent is not a directory: $probe"
    physical="$dir$tail"
}

here=$(cd -P -- "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel)
pgbin=$(cd "${PGBIN:?set PGBIN}" && pwd)
python=$(command -v "${PYTHON:?set PYTHON}")
base=$(git -C "$repo" rev-parse --verify "${BASE:-cb95be8e30ca6678a5901883f1dc15eeee514545}^{commit}")
cand=$(git -C "$repo" rev-parse --verify "${CAND:?set CAND}^{commit}")
rounds=${BENCH_ROUNDS:-5}
if [[ $# -gt 0 ]]; then
    out=$1
else
    mkdir -p "$here/reruns"
    out="$here/reruns/$(date -u '+%Y%m%dT%H%M%SZ')-${cand:0:12}"
fi
[[ $out == /* ]] || out="$PWD/$out"
[[ -d $here/results ]] || refuse "archived results/ directory is missing: $here/results"
physical_target "$out" "$here/results"
out=$physical
mkdir -p "$(dirname "$out")"
mkdir "$out" 2>/dev/null || refuse "output directory must be new: $out"
lab=$(mktemp -d "${TMPDIR:-/tmp}/p128.XXXXXX")
ulimit -n 4096

pg() {
    local executable=$1
    shift
    env -i PATH="$PATH" LC_ALL=C "$pgbin/$executable" "$@"
}

cleanup() {
    if [[ -s "$lab/data/postmaster.pid" ]]; then
        pg pg_ctl -D "$lab/data" -m fast -w stop >/dev/null || true
    fi
    rm -rf -- "$lab"
}
trap cleanup EXIT

pg initdb -D "$lab/data" -U p128 -A trust --no-locale --encoding=UTF8 >/dev/null
pg pg_ctl -D "$lab/data" -l "$lab/postgres.log" \
    -o "-h '' -k '$lab' -p 5432 -c unix_socket_permissions=0700 -c max_connections=200" \
    -w start >/dev/null

for side in base cand; do
    sha=$base
    [[ $side == cand ]] && sha=$cand
    mkdir "$lab/$side"
    git -C "$repo" archive -o "$lab/$side.tar" "$sha" backend
    tar -xf "$lab/$side.tar" -C "$lab/$side"
done

# name|source side|settings (environment for pydantic Settings)
variants=(
    "base|base|"
    "cand|cand|"
    "cand-legacy|cand|PEER_BODY_CONCURRENCY=8 PREAUTH_CONCURRENCY=8 DB_POOL_SIZE=5 DB_MAX_OVERFLOW=10"
    "cand-pool5x10|cand|DB_POOL_SIZE=5 DB_MAX_OVERFLOW=10"
    "cand-pool20x20|cand|DB_POOL_SIZE=20 DB_MAX_OVERFLOW=20"
    "cand-peer64|cand|PEER_BODY_CONCURRENCY=64"
)
names=()
for variant in "${variants[@]}"; do
    IFS='|' read -r name side settings <<<"$variant"
    names+=("$name")
    db="p128_${name//-/_}"
    url="postgresql+psycopg://p128@/$db?host=$lab&port=5432"
    pg psql -h "$lab" -U p128 -d postgres -qc "CREATE DATABASE $db"
    (cd "$lab/$side/backend" && env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONPATH=. \
        PYTHONDONTWRITEBYTECODE=1 ENVIRONMENT=test PROVIDER=mock \
        AUTH_PEPPER=isolated-synthetic-p128-lab-pepper-000000 DATABASE_URL="$url" \
        "$python" -m alembic upgrade head >/dev/null 2>"$lab/$name.alembic.err") \
        || { echo "migration failed for $name" >&2; tail -20 "$lab/$name.alembic.err" >&2; exit 1; }
    version=$(pg psql -h "$lab" -U p128 -d "$db" -Atc "SELECT version_num FROM alembic_version")
    [[ $version == 0020 ]] || { echo "unexpected alembic head for $name: $version" >&2; exit 1; }
    # shellcheck disable=SC2086
    (cd "$lab/$side/backend" && env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONPATH=. \
        PYTHONDONTWRITEBYTECODE=1 BENCH_ROUNDS="$rounds" $settings \
        "$python" "$here/measure_admission.py" "$url" "$name" \
        >"$out/$name.json" 2>"$lab/$name.err") || { tail -20 "$lab/$name.err" >&2; exit 1; }
    echo "$name alembic=$version settings=[${settings}]" >>"$out/variants.txt"
done

{
    echo "base=$base"
    echo "cand=$cand"
    echo "harness=$(git -C "$repo" rev-parse HEAD) $(shasum -a 256 "$here/measure_admission.py" | cut -d' ' -f1)"
    echo "rounds=$rounds"
    echo "date=$(date '+%Y-%m-%dT%H:%M:%S%z')"
    echo "os=$(uname -srm)"
    [[ $(uname) == Darwin ]] && echo "macos=$(sw_vers -productVersion)"
    echo "cpu=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || uname -p) cores=$(getconf _NPROCESSORS_ONLN)"
    echo "postgres=$("$pgbin/postgres" --version)"
    "$python" -c "import sys, sqlalchemy, psycopg, fastapi, starlette, uvicorn; print(f'python={sys.version.split()[0]}'); print(f'sqlalchemy={sqlalchemy.__version__}'); print(f'psycopg={psycopg.__version__}'); print(f'fastapi={fastapi.__version__}'); print(f'starlette={starlette.__version__}'); print(f'uvicorn={uvicorn.__version__}')"
} >"$out/environment.txt"

"$python" "$here/summarize.py" "$out" "${names[@]}" | tee "$out/summary.txt"
echo "results: $out"
