#!/usr/bin/env bash
# Usage: PYTHON=<python-with-deps> PGBIN=<postgres-bin> BASE=<sha> [CAND=<sha>] \
#   bash run.sh <new-output-directory>
set -euo pipefail

here=$(cd -P -- "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel)
python=$(command -v "${PYTHON:?set PYTHON}")
pgbin=$(cd "${PGBIN:?set PGBIN}" && pwd -P)
base=$(git -C "$repo" rev-parse --verify "${BASE:?set BASE}^{commit}")
cand=""
if [[ -n ${CAND:-} ]]; then
    cand=$(git -C "$repo" rev-parse --verify "${CAND}^{commit}")
fi
out=$1
[[ $out == /* ]] || out="$PWD/$out"
[[ ! -e $out ]] || { echo "Output must be new: $out" >&2; exit 2; }
mkdir -p "$(dirname "$out")"
mkdir "$out"
lab=$(mktemp -d "${TMPDIR:-/tmp}/terminal-result-cache.XXXXXX")

cleanup() {
    status=$?
    trap - EXIT
    if [[ -s $lab/data/postmaster.pid ]]; then
        if ! "$pgbin/pg_ctl" -D "$lab/data" -m fast -w stop \
            >"$out/postgresql-stop.log" 2>&1; then
            echo "PostgreSQL stop failed; preserved data directory: $lab/data" >&2
            echo "PostgreSQL stop log: $out/postgresql-stop.log" >&2
            exit 1
        fi
    fi
    rm -rf -- "$lab"
    exit "$status"
}
trap cleanup EXIT

"$pgbin/initdb" -D "$lab/data" -U terminal -A trust --no-locale --encoding=UTF8 \
    >"$out/postgresql-init.log" 2>&1
"$pgbin/pg_ctl" -D "$lab/data" -l "$out/postgresql-server.log" \
    -o "-h '' -k '$lab' -p 55441 -c unix_socket_permissions=0700" -w start >/dev/null

sides=(base)
[[ -z $cand ]] || sides+=(cand)
for side in "${sides[@]}"; do
    sha=$base
    [[ $side == base ]] || sha=$cand
    mkdir "$lab/$side"
    git -C "$repo" archive -o "$lab/$side.tar" "$sha" backend
    tar -xf "$lab/$side.tar" -C "$lab/$side"
done

"$python" - "$lab" "${sides[@]}" <<'EOF'
import psycopg
import sys
with psycopg.connect(
    f"host={sys.argv[1]} port=55441 user=terminal dbname=postgres", autocommit=True
) as connection:
    for side in sys.argv[2:]:
        connection.execute(f"CREATE DATABASE terminal_result_{side}")
EOF

{
    echo "BASE=$base"
    echo "CAND=$cand"
    echo "PYTHON=$python"
    echo "PGBIN=$pgbin"
    echo "OUTPUT=$out"
    echo "COMMAND=BASE=$base CAND=$cand PYTHON=$python PGBIN=$pgbin bash $here/run.sh $out"
    echo "DATE=$(date '+%Y-%m-%dT%H:%M:%S%z')"
    echo "OS=$(uname -srm)"
    [[ $(uname) != Darwin ]] || echo "MACOS=$(sw_vers -productVersion)"
    echo "POSTGRES=$("$pgbin/postgres" --version)"
    "$python" -c "import sys, sqlalchemy, psycopg, fastapi, httpx, cryptography; print('PYTHON_VERSION='+sys.version.split()[0]); print('SQLALCHEMY='+sqlalchemy.__version__); print('PSYCOPG='+psycopg.__version__); print('FASTAPI='+fastapi.__version__); print('HTTPX='+httpx.__version__); print('CRYPTOGRAPHY='+cryptography.__version__)"
} >"$out/environment.txt"

for side in "${sides[@]}"; do
    sha=$base
    [[ $side == base ]] || sha=$cand
    for mode in sqlite postgresql; do
        if [[ $mode == sqlite ]]; then
            url="sqlite:///$lab/$side/terminal-result.sqlite"
        else
            url="postgresql+psycopg://terminal@/terminal_result_$side?host=$lab&port=55441"
        fi
        (
            cd "$lab/$side/backend"
            env -i PATH="$PATH" HOME="$lab" LC_ALL=C PYTHONDONTWRITEBYTECODE=1 \
                ENVIRONMENT=test PROVIDER=mock ALLOW_REAL_AI=false AUTH_MODE=account \
                "$python" -B "$here/measure_terminal_result_cache.py" \
                "$url" "$side-$mode-$sha" "${REPEATS:-30}" \
                >"$out/$side-$mode.json" 2>"$out/$side-$mode.stderr.log"
        )
    done
done

"$python" - "$out" <<'EOF'
import json
from pathlib import Path
import sys
for path in sorted(Path(sys.argv[1]).glob("*-*.json")):
    data = json.loads(path.read_text())
    for result in data["results"]:
        print(
            f"{path.stem:28} {result['route']:13} gets={result['gets']:2} "
            f"decrypts={result['total_decrypts']:2} warm={result['warm_decrypts']:2} "
            f"sql={result['total_sql_calls']:3} cold_ms={result['cold_elapsed_ms']:.3f} "
            f"warm_mean_ms={result['warm_mean_ms']:.3f}"
        )
EOF
echo "results: $out"
