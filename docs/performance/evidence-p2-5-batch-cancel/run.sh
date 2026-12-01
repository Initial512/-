#!/usr/bin/env bash
# Run in the backend directory of the clean checkout under test.
set -euo pipefail
mode=${1:?usage: bash run.sh sqlite|postgresql new-output-directory [pytest args]}
out=${2:?choose a new output directory}
shift 2
if [[ $mode != sqlite && $mode != postgresql ]]; then
    echo "Expected sqlite or postgresql" >&2
    exit 2
fi
if [[ ! -f alembic.ini || ! -d tests ]]; then
    echo "Run from the backend directory of the checkout under test" >&2
    exit 2
fi
python_bin=${PYTHON:?set PYTHON to a Python executable with the backend dependencies}
mkdir "$out"
out=$(cd "$out" && pwd)
unset QINGSHI_AUTH_TEST_DATABASE QINGSHI_P25_EVIDENCE
export PYTHONDONTWRITEBYTECODE=1
if [[ $mode == postgresql ]]; then
    pgbin=${PGBIN:?set PGBIN to the PostgreSQL bin directory}
    lab=$(mktemp -d /tmp/p25-db.XXXXXX)
    cleanup() {
        if [[ -s $lab/data/postmaster.pid ]]; then
            "$pgbin/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null
        fi
        rm -rf -- "$lab"
    }
    trap cleanup EXIT
    "$pgbin/initdb" -D "$lab/data" -U p25 -A trust --no-locale --encoding=UTF8 >"$out/postgresql-init.log" 2>&1
    "$pgbin/pg_ctl" -D "$lab/data" -l "$out/postgresql-server.log" \
        -o "-h '' -k '$lab' -p 55439 -c unix_socket_permissions=0700" -w start
    "$pgbin/postgres" --version
    export QINGSHI_AUTH_TEST_DATABASE="postgresql+psycopg://p25@/postgres?host=$lab&port=55439"
    export QINGSHI_P25_EVIDENCE="$out/measurements.jsonl"
fi
if [[ $# == 0 ]]; then
    set -- tests
fi
"$python_bin" -B -m pytest -v -p no:cacheprovider -rs \
    --basetemp="$out/pytest-$mode" --junitxml="$out/$mode.xml" "$@" | tee "$out/pytest.log"
