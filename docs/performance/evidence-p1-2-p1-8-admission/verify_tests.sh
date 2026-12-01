#!/usr/bin/env bash
# Rerun the P1-2 / P1-8 regressions of CAND on SQLite and an isolated PostgreSQL
# (Unix socket only), then run the new tests of CAND against BASE source.
# Usage: PGBIN=<dir> PYTHON=<python with backend test deps> [BASE=<sha>] CAND=<sha> \
#        ./verify_tests.sh <new_output_dir>
# Exit codes:
#   0  candidate runs passed and the baseline comparison failed exactly as expected
#   1  a candidate run (SQLite or PostgreSQL) did not pass; takes precedence
#   2  usage error or the output directory already exists (nothing written)
#   3  candidate runs passed, but the baseline comparison did not fail exactly as expected
set -uo pipefail

here=$(cd -P -- "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel)
pgbin=$(cd "${PGBIN:?set PGBIN}" && pwd) || exit 2
python=$(command -v "${PYTHON:?set PYTHON}") || exit 2
base=$(git -C "$repo" rev-parse --verify "${BASE:-cb95be8e30ca6678a5901883f1dc15eeee514545}^{commit}") || exit 2
cand=$(git -C "$repo" rev-parse --verify "${CAND:?set CAND}^{commit}") || exit 2
out=${1:-}
[[ -n $out ]] || { echo "usage: verify_tests.sh <new_output_dir>" >&2; exit 2; }
[[ -e $out || -L $out ]] && { echo "output directory must be new: $out" >&2; exit 2; }
mkdir -p "$out" || exit 2
lab=$(mktemp -d "${TMPDIR:-/tmp}/p128t.XXXXXX") || exit 2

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

pg initdb -D "$lab/data" -U p128 -A trust --no-locale --encoding=UTF8 >/dev/null || exit 1
pg pg_ctl -D "$lab/data" -l "$lab/postgres.log" \
    -o "-h '' -k '$lab' -p 5432 -c unix_socket_permissions=0700" -w start >/dev/null || exit 1
for side in base cand; do
    sha=$base
    [[ $side == cand ]] && sha=$cand
    mkdir "$lab/$side"
    git -C "$repo" archive -o "$lab/$side.tar" "$sha" backend || exit 1
    tar -xf "$lab/$side.tar" -C "$lab/$side" || exit 1
done

files=(tests/test_proxy.py tests/test_api.py tests/test_auth.py tests/test_recipe_admission.py tests/test_readiness.py)
# New tests that must fail on the baseline. The bounds test is left out: the
# baseline also rejects its out-of-range values, as unknown settings.
expected_failures=(
    tests/test_proxy.py::test_peer_limit_counts_the_client_resolved_by_trusted_proxy
    tests/test_api.py::test_entry_limits_and_pool_defaults
    tests/test_api.py::test_entry_limits_and_pool_accept_their_range
    tests/test_recipe_admission.py::test_same_egress_ordinary_requests_share_the_peer_limit
    tests/test_recipe_admission.py::test_recipe_accounts_beyond_eight_submit_from_one_egress
    tests/test_recipe_admission.py::test_recipe_shared_peer_limit_releases_every_slot
    tests/test_readiness.py::test_recovery_wait_leaves_pool_slot_for_requests
)
expected_count=9  # two of the functions above have two parameter sets each

migrate() {
    local side=$1 db=$2
    pg psql -h "$lab" -U p128 -d postgres -qc "CREATE DATABASE $db" || return 1
    (cd "$lab/$side/backend" && env -i PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONPATH=. \
        PYTHONDONTWRITEBYTECODE=1 ENVIRONMENT=test PROVIDER=mock \
        AUTH_PEPPER=isolated-synthetic-p128-lab-pepper-000000 \
        DATABASE_URL="postgresql+psycopg://p128@/$db?host=$lab&port=5432" \
        "$python" -m alembic upgrade head >/dev/null 2>&1) || return 1
    echo "alembic_version=$(pg psql -h "$lab" -U p128 -d "$db" -Atc 'SELECT version_num FROM alembic_version')"
}

# run NAME SOURCE DATABASE PYTEST_ARGS...; sets $status to pytest's exit code.
run() {
    local name=$1 side=$2 database=$3
    shift 3
    local source=$cand dir=$lab/cand/backend
    if [[ $side == base ]]; then
        source=$base
        dir=$lab/base/backend
    fi
    {
        echo "## $name"
        echo "source=$side $source"
        [[ $side == base ]] && echo "tests copied from $cand"
        echo "database=${database:-isolated SQLite per test}"
        printf 'command: python -m pytest -q -p no:cacheprovider -rs'
        printf ' %q' "$@"
        echo
    } >"$out/$name.txt"
    local envs=(PATH="$PATH" LC_ALL=C HOME="$lab" PYTHONDONTWRITEBYTECODE=1)
    if [[ -n $database ]]; then
        if ! migrate "$side" "$database" >>"$out/$name.txt"; then
            echo "migration failed" >>"$out/$name.txt"
            status=1
            return
        fi
        envs+=("QINGSHI_AUTH_TEST_DATABASE=postgresql+psycopg://p128@/$database?host=$lab&port=5432")
    fi
    (cd "$dir" && env -i "${envs[@]}" "$python" -m pytest -q -p no:cacheprovider -rs "$@") \
        >"$lab/$name.raw" 2>&1
    status=$?
    grep -v -E "Warning|warnings.warn|^  |testclient.py:37|_generate_schema|^tests/test_auth.py::test_" \
        "$lab/$name.raw" >>"$out/$name.txt"
    echo "exit=$status" >>"$out/$name.txt"
    echo "$name: $(tail -2 "$out/$name.txt" | head -1) (exit $status)"
}

result=0
run tests-sqlite cand "" "${files[@]}"
[[ $status == 0 ]] || result=1
run tests-postgresql cand p128_cand "${files[@]}"
[[ $status == 0 ]] || result=1

cp "$lab/cand/backend/tests/"{test_proxy.py,test_api.py,test_recipe_admission.py,test_readiness.py} \
    "$lab/base/backend/tests/"
run tests-new-on-base base p128_base --tb=line --junitxml="$lab/base.xml" "${expected_failures[@]}"
# pytest exits 1 when tests ran and some failed; every selected case must be a failure.
verdict=$("$python" - "$lab/base.xml" "$expected_count" "$status" <<'EOF'
import sys
from xml.etree import ElementTree

path, expected, status = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
try:
    cases = list(ElementTree.parse(path).getroot().iter("testcase"))
except (OSError, ElementTree.ParseError):
    cases = []
failed = [c for c in cases if c.find("failure") is not None]
others = [c.get("name") for c in cases if c.find("failure") is None]
ok = status == 1 and len(cases) == expected and len(failed) == expected
print(("expected" if ok else "UNEXPECTED")
      + f": pytest exit {status}, {len(failed)}/{len(cases)} failed, expected {expected}"
      + (f", not failing: {others}" if others else ""))
EOF
)
echo "baseline comparison $verdict" | tee -a "$out/tests-new-on-base.txt"
[[ $verdict == expected:* || $result != 0 ]] || result=3

{
    echo "base=$base"
    echo "cand=$cand"
    echo "date=$(date '+%Y-%m-%dT%H:%M:%S%z')"
    echo "postgres=$("$pgbin/postgres" --version)"
    "$python" -c "import sys, pytest, sqlite3; print(f'python={sys.version.split()[0]}'); print(f'pytest={pytest.__version__}'); print(f'sqlite={sqlite3.sqlite_version}')"
    echo "exit=$result"
} >"$out/tests-environment.txt"
echo "results: $out (exit $result)"
exit $result
