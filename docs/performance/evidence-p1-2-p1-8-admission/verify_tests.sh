#!/usr/bin/env bash
# Rerun the P1-2 / P1-8 regressions on SQLite and an isolated PostgreSQL
# (Unix socket only), then run the new tests of CAND against BASE source.
# Usage: PGBIN=<dir> PYTHON=<python with backend test deps> [BASE=<sha>] CAND=<sha> \
#        ./verify_tests.sh <new_output_dir>
set -uo pipefail

here=$(cd -P -- "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel)
pgbin=$(cd "${PGBIN:?set PGBIN}" && pwd)
python=$(command -v "${PYTHON:?set PYTHON}")
base=$(git -C "$repo" rev-parse --verify "${BASE:-cb95be8e30ca6678a5901883f1dc15eeee514545}^{commit}") || exit 1
cand=$(git -C "$repo" rev-parse --verify "${CAND:?set CAND}^{commit}") || exit 1
out=${1:?output directory}
[[ -e $out ]] && { echo "output directory must be new: $out" >&2; exit 2; }
mkdir -p "$out"
lab=$(mktemp -d "${TMPDIR:-/tmp}/p128t.XXXXXX")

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
    -o "-h '' -k '$lab' -p 5432 -c unix_socket_permissions=0700" -w start >/dev/null
for side in base cand; do
    sha=$base
    [[ $side == cand ]] && sha=$cand
    mkdir "$lab/$side"
    git -C "$repo" archive "$sha" backend | tar -x -C "$lab/$side"
done

files=(tests/test_proxy.py tests/test_api.py tests/test_auth.py tests/test_recipe_admission.py tests/test_readiness.py)
new_tests="peer_limit or entry_limits or same_egress or beyond_eight or shared_peer or recovery_wait_leaves"

migrate() {
    local side=$1 db=$2
    pg psql -h "$lab" -U p128 -d postgres -qc "CREATE DATABASE $db"
    (cd "$lab/$side/backend" && env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONPATH=. \
        PYTHONDONTWRITEBYTECODE=1 ENVIRONMENT=test PROVIDER=mock \
        AUTH_PEPPER=isolated-synthetic-p128-lab-pepper-000000 \
        DATABASE_URL="postgresql+psycopg://p128@/$db?host=$lab&port=5432" \
        "$python" -m alembic upgrade head >/dev/null 2>&1)
    echo "alembic_version=$(pg psql -h "$lab" -U p128 -d "$db" -Atc 'SELECT version_num FROM alembic_version')"
}

run() {
    local name=$1 side=$2 database=$3
    shift 3
    {
        echo "## $name"
        echo "source=$side $( [[ $side == cand ]] && echo "$cand" || echo "$base" )"
        [[ $side == base-with-cand-tests ]] && echo "tests copied from $cand"
        echo "database=${database:-isolated SQLite per test}"
        printf 'command: python -m pytest -q -p no:cacheprovider -rs'
        printf ' %q' "$@"
        echo
    } >"$out/$name.txt"
    local dir=$lab/$side/backend
    [[ $side == base-with-cand-tests ]] && dir=$lab/base/backend
    local envs=(PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONDONTWRITEBYTECODE=1)
    if [[ -n $database ]]; then
        migrate "${side%%-*}" "$database" >>"$out/$name.txt"
        envs+=("QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://p128@/$database?host=$lab&port=5432")
    fi
    (cd "$dir" && env -i "${envs[@]}" \
        "$python" -m pytest -q -p no:cacheprovider -rs "$@" 2>&1 \
        | grep -v -E "Warning|warnings.warn|^  |testclient.py:37|_generate_schema|^tests/test_auth.py::test_") \
        >>"$out/$name.txt"
    echo "exit=$?" >>"$out/$name.txt"  # pytest's status (pipefail)
    tail -2 "$out/$name.txt"
}

run tests-sqlite cand "" "${files[@]}"
run tests-postgresql cand p128_cand "${files[@]}"
cp "$lab/cand/backend/tests/"{test_proxy.py,test_api.py,test_recipe_admission.py,test_readiness.py} \
    "$lab/base/backend/tests/"
run tests-new-on-base base-with-cand-tests p128_base --tb=line -k "$new_tests" \
    tests/test_proxy.py tests/test_api.py tests/test_recipe_admission.py tests/test_readiness.py
{
    echo "base=$base"
    echo "cand=$cand"
    echo "date=$(date '+%Y-%m-%dT%H:%M:%S%z')"
    echo "postgres=$("$pgbin/postgres" --version)"
    "$python" -c "import sys, pytest, sqlite3; print(f'python={sys.version.split()[0]}'); print(f'pytest={pytest.__version__}'); print(f'sqlite={sqlite3.sqlite_version}')"
} >"$out/tests-environment.txt"
echo "results: $out"
