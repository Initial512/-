#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "${P26_REPO:-$here/../../..}" && pwd)
python=${PYTHON:-python3}
python=$(command -v "$python")
pgbin=$(cd "${PGBIN:-$(pg_config --bindir)}" && pwd)
out=${1:-"$here/results.json"}
if [[ "$out" != /* ]]; then
    out="$PWD/$out"
fi
lab=$(mktemp -d /tmp/p26.XXXXXX)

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
            tail -n 15 "$lab/$cluster/postgres.log" >&2
        fi
    done
    if [[ ! -s "$lab/a/data/postmaster.pid" && ! -s "$lab/b/data/postmaster.pid" ]]; then
        rm -rf -- "$lab"
    fi
}
trap cleanup EXIT

for cluster in a b; do
    socket="$lab/$cluster"
    mkdir -m 700 "$socket"
    pg initdb -D "$socket/data" -U p26 -A trust --no-locale --encoding=UTF8 >/dev/null
    pg pg_ctl -D "$socket/data" -l "$socket/postgres.log" \
        -o "-h '' -k '$socket' -p 5432 -c unix_socket_permissions=0700 -c shared_preload_libraries=pg_stat_statements" \
        -w start >/dev/null
done

for db in p26_source p26_same p26_restore p26_epoch p26_bench p26_existing; do
    pg createdb -h "$lab/a" -p 5432 -U p26 "$db"
done
pg createdb -h "$lab/b" -p 5432 -U p26 p26_source

py() {
    local db=$1
    shift
    local url="postgresql+psycopg://p26@/$db?host=$lab/a&port=5432"
    env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONDONTWRITEBYTECODE=1 \
        PYTHONPATH="$repo/backend:$repo/backend/tests" \
        P26_LAB="$lab" PGBIN="$pgbin" \
        ENVIRONMENT=test PROVIDER=mock ALLOW_REAL_AI=false \
        AUTH_PEPPER=isolated-synthetic-dispatch-lab-pepper \
        DATABASE_URL="$url" QINGSHI_AUTH_TEST_DATABASE="$url" "$python" "$@"
}

cd "$repo/backend"
for db in p26_source p26_restore p26_epoch p26_bench; do
    py "$db" -m alembic upgrade head
done
pg psql -X -h "$lab/a" -p 5432 -U p26 -d p26_bench -v ON_ERROR_STOP=1 \
    -c 'CREATE EXTENSION pg_stat_statements' >/dev/null

py p26_source -m pytest -v -p no:cacheprovider "$here/test_isolation.py"
py p26_existing -m pytest -q -p no:cacheprovider tests/test_dispatch_gate.py tests/test_worker_polling.py tests/test_queue.py tests/test_s1_s6_queue.py
py p26_bench "$here/benchmark.py" "$out"
