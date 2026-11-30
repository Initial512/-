#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "${P14_REPO:-$here/../../..}" && pwd)
python_bin=$(command -v "${PYTHON:-python3}")
python_bin="$(cd "$(dirname "$python_bin")" && pwd)/$(basename "$python_bin")"
pgbin=$(cd "${PGBIN:-$(pg_config --bindir)}" && pwd)
mkdir -p "${1:?usage: run.sh OUTPUT_DIRECTORY}"
out=$(cd "$1" && pwd)
lab=$(mktemp -d /tmp/qs-p14.XXXXXX)

pg() {
    local executable=$1
    shift
    env -i PATH="$PATH" LC_ALL=C "$pgbin/$executable" "$@"
}

cleanup() {
    local status=$?
    if [[ -s "$lab/data/postmaster.pid" ]]; then
        pg pg_ctl -D "$lab/data" -m fast -w stop >/dev/null || true
    fi
    if [[ $status != 0 && -f "$lab/postgres.log" ]]; then
        tail -n 20 "$lab/postgres.log" >&2
    fi
    if [[ ! -s "$lab/data/postmaster.pid" ]]; then
        rm -rf -- "$lab"
    fi
}
trap cleanup EXIT

pg initdb -D "$lab/data" -U p14 -A trust --no-locale --encoding=UTF8 >/dev/null
pg pg_ctl -D "$lab/data" -l "$lab/postgres.log" \
    -o "-h '' -k '$lab' -p 5432 -c unix_socket_permissions=0700 -c autovacuum=off -c timezone=UTC" \
    -w start
for database in p14_bench p14_tests; do
    pg createdb -h "$lab" -p 5432 -U p14 "$database"
done

py() {
    local database=$1
    shift
    local url="postgresql+psycopg://p14@/$database?host=$lab&port=5432"
    env -i PATH="$PATH" LC_ALL=C PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$repo/backend" \
        ENVIRONMENT=test PROVIDER=mock ALLOW_REAL_AI=false \
        AUTH_PEPPER=isolated-synthetic-p14-lab-pepper \
        DATABASE_URL="$url" QINGSHI_AUTH_TEST_DATABASE="$url" "$python_bin" "$@"
}

cd "$repo/backend"
py p14_bench -m alembic upgrade head
py p14_bench "$here/benchmark.py" "$out" "$lab"
py p14_tests -m pytest -q -p no:cacheprovider \
    tests/test_sync.py tests/test_meal_photos.py tests/test_auth.py::test_delete_and_retention \
    2>&1 | tee "$out/postgres-regression.log"
