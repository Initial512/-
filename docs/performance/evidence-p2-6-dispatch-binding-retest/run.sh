#!/usr/bin/env bash
set -euo pipefail

here=$(cd -P "$(dirname "$0")" && pwd)
historical="$here/../evidence-p2-6-dispatch-binding"
repo=$(cd "$here/../../.." && pwd)
python=$(command -v "${PYTHON:-python3}")
out=$("$python" -B - "${1:?usage: run.sh OUTPUT_DIRECTORY}" "$historical" "$here" <<'PY'
import sys
from os.path import samestat
from pathlib import Path

def inside_archive(path, archives):
    # A spelling alias can resolve to the same directory on case-insensitive filesystems.
    for ancestor in (path, *path.parents):
        try:
            info = ancestor.stat()
        except FileNotFoundError:
            continue
        if any(samestat(info, archive) for archive in archives):
            return True
    return False

try:
    output = Path(sys.argv[1]).resolve(strict=False)
    archives = [Path(path).stat() for path in sys.argv[2:]]
    protected = inside_archive(output, archives)
except (OSError, RuntimeError) as error:
    print(f"Cannot resolve output directory: {error}", file=sys.stderr)
    raise SystemExit(2)
if protected:
    print("Use a separate output directory", file=sys.stderr)
    raise SystemExit(2)
# The slash preserves directory names ending in a newline through shell substitution.
print(f"{output}/")
PY
)
out=${out%/}
for file in serial.json default.json run.log; do
    if [[ -e "$out/$file" || -L "$out/$file" ]]; then
        echo "Choose a fresh output directory; $out/$file exists" >&2
        exit 2
    fi
done

pgbin=$(cd "${PGBIN:-$(pg_config --bindir)}" && pwd)
mkdir -p "$out"
exec >"$out/run.log" 2>&1
lab=$(mktemp -d /tmp/p26r.XXXXXX)

pg() {
    local executable=$1
    shift
    env -i PATH="$PATH" LC_ALL=C "$pgbin/$executable" "$@"
}

cleanup() {
    local status=$?
    for cluster in a b; do
        if [[ -s "$lab/$cluster/data/postmaster.pid" ]]; then
            pg pg_ctl -D "$lab/$cluster/data" -m fast -w stop >/dev/null || true
        fi
        if [[ $status != 0 && -f "$lab/$cluster/postgres.log" ]]; then
            tail -n 20 "$lab/$cluster/postgres.log" >&2
        fi
    done
    if [[ ! -s "$lab/a/data/postmaster.pid" && ! -s "$lab/b/data/postmaster.pid" ]]; then
        rm -rf -- "$lab"
    fi
    echo "Exit status: $status"
}
trap cleanup EXIT

printf 'Source SHA: %s\n' "$(git -C "$repo" rev-parse HEAD)"
pg postgres --version
"$python" --version
for cluster in a b; do
    socket="$lab/$cluster"
    mkdir -m 700 "$socket"
    pg initdb -D "$socket/data" -U p26 -A trust --no-locale --encoding=UTF8 >/dev/null
    pg pg_ctl -D "$socket/data" -l "$socket/postgres.log" \
        -o "-h '' -k '$socket' -p 5432 -c unix_socket_permissions=0700 -c shared_preload_libraries=pg_stat_statements" \
        -w start >/dev/null
done

# Give the original database on each cluster the same OID for the cross-cluster check.
pg createdb -h "$lab/b" -p 5432 -U p26 p26_source
for db in p26_source p26_same p26_restore p26_epoch p26_serial p26_default p26_timer p26_existing; do
    pg createdb -h "$lab/a" -p 5432 -U p26 "$db"
done

py() {
    local db=$1
    shift
    local url="postgresql+psycopg://p26@/$db?host=$lab/a&port=5432"
    printf '+ [%s] python' "$db"
    printf ' %q' "$@"
    printf '\n'
    env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONDONTWRITEBYTECODE=1 \
        PYTHONPATH="$repo/backend:$repo/backend/tests:$historical" \
        P26_LAB="$lab" PGBIN="$pgbin" \
        ENVIRONMENT=test PROVIDER=mock ALLOW_REAL_AI=false \
        AUTH_PEPPER=isolated-synthetic-dispatch-lab-pepper \
        DATABASE_URL="$url" QINGSHI_AUTH_TEST_DATABASE="$url" "$python" "$@"
}

cd "$repo/backend"
for mode in serial default; do
    db="p26_$mode"
    py "$db" -m alembic upgrade head
    pg psql -X -h "$lab/a" -p 5432 -U p26 -d "$db" -v ON_ERROR_STOP=1 \
        -c 'CREATE EXTENSION pg_stat_statements' >/dev/null
    py "$db" "$here/measure.py" "$mode" "$out/$mode.json"
done

for db in p26_source p26_restore p26_epoch p26_timer; do
    py "$db" -m alembic upgrade head
done
py p26_source -m pytest -v -p no:cacheprovider --basetemp "$lab/pytest-isolation" \
    "$historical/test_isolation.py"
py p26_timer -m pytest -q -s -p no:cacheprovider --basetemp "$lab/pytest-timer" \
    "$here/test_worker_timer.py"
py p26_existing -m pytest -q -rs -p no:cacheprovider --basetemp "$lab/pytest-backend" \
    tests/test_dispatch_gate.py tests/test_worker_polling.py tests/test_queue.py tests/test_s1_s6_queue.py
