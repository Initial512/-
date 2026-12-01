#!/usr/bin/env bash
# Reproduce the P1-6 /health/ready SQL counts on an isolated PostgreSQL.
# Usage: PGBIN=<dir with initdb/pg_ctl/postgres> PYTHON=<python with backend deps> \
#        [BASE=<sha>] CAND=<sha> ./run.sh [new_output_dir]
# Output goes to a NEW directory (default: reruns/<UTC time>-<cand>). Exit code 2,
# with nothing written, when the target already exists, lies inside the archived
# results/ directory (matched by filesystem identity, so case aliases, symlinks,
# "link/.." and not-yet-existing parents are covered), has "." or ".." in its
# missing part, or has a non-directory where a parent should be.
# The check and the write use one physical path: the existing part resolved the
# way the kernel does (cd -P), plus the missing tail.
set -euo pipefail

refuse() {
    echo "$1" >&2
    exit 2
}

# True when physical directory $1, or any ancestor, is the archive directory $2
# (same device and inode).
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
    # Walk up to the deepest part that exists (a dangling symlink counts).
    while [[ ! -e $probe && ! -L $probe ]]; do
        name=$(basename "$probe")
        [[ $name == . || $name == .. ]] && refuse "output path must not contain . or ..: $target"
        tail="/$name$tail"
        probe=$(dirname "$probe")
    done
    if [[ -d $probe ]]; then
        dir=$(cd -P -- "$probe" 2>/dev/null && pwd -P) || refuse "cannot resolve output path: $probe"
        [[ $dir == /* ]] || refuse "cannot resolve output path: $probe"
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
base=$(git -C "$repo" rev-parse --verify "${BASE:-6dc806c6c590b93448c7a9d8016e59592a2d9228}^{commit}")
cand=$(git -C "$repo" rev-parse --verify "${CAND:?set CAND}^{commit}")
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
lab=$(mktemp -d "${TMPDIR:-/tmp}/p16.XXXXXX")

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

# Unix socket only (no TCP listener), trust auth for a throwaway local user.
pg initdb -D "$lab/data" -U p16 -A trust --no-locale --encoding=UTF8 >/dev/null
pg pg_ctl -D "$lab/data" -l "$lab/postgres.log" \
    -o "-h '' -k '$lab' -p 5432 -c unix_socket_permissions=0700 -c log_line_prefix='%m [%p] db=%d '" \
    -w start >/dev/null

for side in base cand; do
    sha=$base
    [[ $side == cand ]] && sha=$cand
    mkdir "$lab/$side"
    git -C "$repo" archive -o "$lab/$side.tar" "$sha" backend
    tar -xf "$lab/$side.tar" -C "$lab/$side"
done

py() {
    local side=$1 db=$2
    shift 2
    (cd "$lab/$side/backend" && env -i PATH="$PATH" LC_ALL=C HOME="$lab" \
        PYTHONDONTWRITEBYTECODE=1 ENVIRONMENT=test PROVIDER=mock ALLOW_REAL_AI=false \
        AUTH_MODE=account AUTH_PEPPER=isolated-synthetic-p16-lab-pepper-000000 \
        MOCK_ACCESS_TOKEN=synthetic-p16-token \
        DATABASE_URL="postgresql+psycopg://p16@/$db?host=$lab&port=5432" \
        "$python" "$@")
}

"$python" - "$lab" <<'EOF'
import sys, psycopg
with psycopg.connect(f"host={sys.argv[1]} port=5432 user=p16 dbname=postgres", autocommit=True) as c:
    for db in ("p16_base", "p16_cand"):
        c.execute(f"CREATE DATABASE {db}")
        c.execute(f"ALTER DATABASE {db} SET log_statement='all'")
EOF

for side in base cand; do
    py "$side" "p16_$side" -m alembic upgrade head
    py "$side" "p16_$side" -c "
from sqlalchemy import create_engine, text; import os
e = create_engine(os.environ['DATABASE_URL'])
with e.connect() as c: v = c.execute(text('SELECT version_num FROM alembic_version')).scalars().all()
assert v == ['0020'], v; print('alembic_version', v)"
done

for side in base cand; do
    sha=$base
    [[ $side == cand ]] && sha=$cand
    py "$side" "p16_$side" "$here/measure_ready.py" \
        "postgresql+psycopg://p16@/p16_$side?host=$lab&port=5432" \
        "$lab/postgres.log" "p16_$side" "$side-$sha" >"$out/$side.json" 2>"$lab/$side.err"
done

{
    echo "base=$base"
    echo "cand=$cand"
    echo "date=$(date '+%Y-%m-%dT%H:%M:%S%z')"
    echo "os=$(uname -srm)"
    [[ $(uname) == Darwin ]] && echo "macos=$(sw_vers -productVersion)"
    echo "postgres=$("$pgbin/postgres" --version)"
    "$python" -c "import sys, sqlalchemy, psycopg, fastapi, httpx; print(f'python={sys.version.split()[0]}'); print(f'sqlalchemy={sqlalchemy.__version__}'); print(f'psycopg={psycopg.__version__}'); print(f'fastapi={fastapi.__version__}'); print(f'httpx={httpx.__version__}')"
} >"$out/environment.txt"

"$python" - "$out" <<'EOF'
import json, sys
for side in ("base", "cand"):
    data = json.load(open(f"{sys.argv[1]}/{side}.json"))
    for r in data["results"]:
        print(f"{side:4} {r['phase']:24} probes={r['probes']:2} status={r['statuses']} "
              f"app={r['app_sql_total']:3} server={r['server_total']:3} "
              f"server_no_tx={r['server_excluding_transaction']:3} kinds={r['server_by_kind']}")
EOF
echo "results: $out"
