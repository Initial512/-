#!/usr/bin/env bash
# Rebuild this archive's raw results from a repository that has both commits.
#   PYTHON=/abs/python PGBIN=/abs/pg/bin bash run.sh NEW_OUTPUT_DIR
# PYTHON needs the locked backend dependencies (uv sync --frozen). The PostgreSQL
# cluster is temporary and listens only on a 0700 Unix socket.
set -euo pipefail
out=${1:?choose a new output directory}
python_bin=${PYTHON:?set PYTHON to a Python with the backend dependencies}
pgbin=${PGBIN:?set PGBIN to the PostgreSQL bin directory}
old_sha=39eff7d5c8fab92c186e4884a10d2662f82d7058
new_sha=${NEW_SHA:-c1ed537d427eec8a40b87dfcc068ce7e49db3941}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
mkdir "$out"
out=$(cd "$out" && pwd)
mkdir "$out/src" "$out/tests" "$out/results" "$out/tmp"
for rev in "$old_sha" "$new_sha"; do
    mkdir "$out/src/$rev"
    # A file, not a pipe: bsdtar stops at the end marker and git gets SIGPIPE.
    git -C "$repo" archive -o "$out/src/$rev.tar" "$rev" backend
    tar -x -f "$out/src/$rev.tar" -C "$out/src/$rev"
done
old="$out/src/$old_sha/backend"
new="$out/src/$new_sha/backend"
unset QINGSHI_AUTH_TEST_DATABASE
export PYTHONDONTWRITEBYTECODE=1

lab=$(mktemp -d /tmp/jpeg-db.XXXXXX)
cleanup() {
    if [[ -s $lab/data/postmaster.pid ]]; then
        "$pgbin/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null
    fi
    rm -rf -- "$lab"
}
trap cleanup EXIT
"$pgbin/initdb" -D "$lab/data" -U jpeg -A trust --no-locale --encoding=UTF8 >"$out/postgresql-init.log" 2>&1
"$pgbin/pg_ctl" -D "$lab/data" -l "$out/postgresql-server.log" \
    -o "-h '' -k '$lab' -p 55443 -c unix_socket_permissions=0700" -w start >/dev/null
pg="postgresql+psycopg://jpeg@/postgres?host=$lab&port=55443"
{
    git -C "$repo" rev-parse "$old_sha" "$new_sha"
    "$pgbin/postgres" --version
    "$python_bin" --version
    sw_vers 2>/dev/null || uname -a
} >"$out/environment.txt"

status=0
suite() {  # label checkout database
    local label=$1 dir=$2 db=$3
    (
        cd "$dir"
        if [[ $db == postgresql ]]; then export QINGSHI_AUTH_TEST_DATABASE="$pg"; fi
        "$python_bin" -B -m pytest -q -p no:cacheprovider -rs \
            --basetemp="$out/tmp/$label" --junitxml="$out/tests/$label.xml" tests
    ) >"$out/tests/$label.log" 2>&1 || { echo "$label" >>"$out/tests/FAILED"; status=1; }
    tail -1 "$out/tests/$label.log"
}
suite candidate-sqlite "$new" sqlite
suite candidate-postgresql "$new" postgresql
suite baseline-sqlite "$old" sqlite
suite baseline-postgresql "$old" postgresql

measure() {  # checkout args...
    local dir=$1
    shift
    (cd "$dir" && PYTHONPATH=. "$python_bin" -B "$here/measure.py" "$@")
}
measure "$new" gen --out "$out/images"
labels=$("$python_bin" -c 'import json,sys; print(" ".join(m["label"] for m in json.load(open(sys.argv[1]))))' "$out/images/manifest.json")
for round in 1 2; do
    for version in old new; do
        dir=$old; [[ $version == new ]] && dir=$new
        measure "$dir" timing --images "$out/images" --db "$pg" --reps 5 --version "$version" \
            --run "$out/tmp/timing-pg-$version-r$round" --out "$out/results/timing-pg-$version-r$round.json"
    done
done
for version in old new; do
    dir=$old; [[ $version == new ]] && dir=$new
    measure "$dir" timing --images "$out/images" --db "sqlite:///$out/tmp/timing-$version.sqlite" \
        --reps 3 --version "$version" --run "$out/tmp/timing-sqlite-$version" \
        --out "$out/results/timing-sqlite-$version-r1.json"
    measure "$dir" tracemalloc --images "$out/images" --db "$pg" --version "$version" \
        --run "$out/tmp/tracemalloc-$version" --out "$out/results/tracemalloc-$version.json"
    for label in $labels; do
        for op in enqueue dispatch; do
            measure "$dir" rss --images "$out/images" --db "$pg" --version "$version" \
                --run "$out/tmp/rss-$version-$label" --label "$label" --op "$op" \
                --out "$out/results/rss-$version-$label-$op.json"
        done
    done
done
for db in sqlite postgresql; do
    url=$pg
    [[ $db == sqlite ]] && url="sqlite:///$out/tmp/compat.sqlite"
    (cd "$new" && "$python_bin" -B "$here/compat.py" drive --old "$old" --new "$new" \
        --db "$url" --run "$out/tmp/compat-$db") | tee "$out/results/compat-$db.txt"
    cp "$out/tmp/compat-$db/steps.jsonl" "$out/results/compat-$db-steps.jsonl"
done
"$python_bin" "$here/summarize.py" "$out" || status=1
(cd "$out" && find tests results images -type f ! -name '*.jpg' | sort | xargs shasum -a 256 >SHA256SUMS)
exit $status
