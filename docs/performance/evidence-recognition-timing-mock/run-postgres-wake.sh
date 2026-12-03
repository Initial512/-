#!/usr/bin/env bash
set -euo pipefail

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
pgbin=${PGBIN:?Set PGBIN to the local PostgreSQL bin directory}
python_bin=${TIMING_PYTHON:-python3.12}
lab=$(mktemp -d /tmp/qingshi-wake-pg.XXXXXX)
port=55443

cleanup() {
    if [[ -s "$lab/data/postmaster.pid" ]]; then
        "$pgbin/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null
    fi
    rm -rf -- "$lab"
}
trap cleanup EXIT

"$pgbin/postgres" --version
"$pgbin/initdb" -D "$lab/data" -U timing -A trust --no-locale --encoding=UTF8 >"$lab/init.log"
"$pgbin/pg_ctl" -D "$lab/data" -l "$lab/server.log" \
    -o "-h '' -k '$lab' -p $port -c unix_socket_permissions=0700" -w start
export QINGSHI_AUTH_TEST_DATABASE="postgresql+psycopg://timing@/postgres?host=$lab&port=$port"
export PROVIDER=mock ALLOW_REAL_AI=false

if [[ $# -eq 0 ]]; then
    set -- tests/test_worker_wake.py tests/test_worker_polling.py tests/test_recognition_wait.py tests/test_queue.py
fi
cd "$root/backend"
"$python_bin" -B -m pytest -q -s -p no:cacheprovider "$@"
