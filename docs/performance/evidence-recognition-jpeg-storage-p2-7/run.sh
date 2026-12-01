#!/usr/bin/env bash
# Rebuild this archive's raw results from a repository that has all commits.
#   PYTHON=/abs/python PGBIN=/abs/pg/bin bash run.sh NEW_OUTPUT_DIR
# PYTHON needs the locked backend dependencies (uv sync --frozen). The PostgreSQL
# cluster is temporary and listens only on a 0700 Unix socket.
set -euo pipefail
python_bin=${PYTHON:?set PYTHON to a Python with the backend dependencies}
pgbin=${PGBIN:?set PGBIN to the PostgreSQL bin directory}
old_sha=39eff7d5c8fab92c186e4884a10d2662f82d7058
prior_sha=ab6ec3ee20884752ed9d8be6bb4ce8b43b8f3386
new_sha=${NEW_SHA:-3f5b13774f96326c25eed147980c2d4562f343b8}
here=$(cd -P "$(dirname "$0")" && pwd -P)
repo=$(cd -P "$(git -C "$here" rev-parse --show-toplevel)" && pwd -P)
migration=migrations/versions/0021_recognition_jpeg_payload.py
# Resolve the physical path, refuse anything in the repository (archives
# included) with exit 2, and create it, before any other directory exists.
# Every later write goes under this one printed path.
out=$("$python_bin" "$here/output_dir.py" "${1-}" "$repo") || exit
mkdir "$out/src" "$out/tests" "$out/results" "$out/tmp"
extract() {  # sha directory
    mkdir -p "$2"
    # A file, not a pipe: bsdtar stops at the end marker and git gets SIGPIPE.
    git -C "$repo" archive -o "$2.tar" "$1" backend
    tar -x -f "$2.tar" -C "$2"
}
extract "$old_sha" "$out/src/old"
extract "$new_sha" "$out/src/new"
# Negative controls: the new tests against the code they must reject.
extract "$new_sha" "$out/src/prior-code"
git -C "$repo" show "$prior_sha:backend/app/queue.py" >"$out/src/prior-code/backend/app/queue.py"
git -C "$repo" show "$prior_sha:backend/$migration" >"$out/src/prior-code/backend/$migration"
# The guard test reads this constant; ab6ec3e's downgrade logic stays as it was.
sed -n '/^JPEG_ROWS = {/,/^}/p' "$out/src/new/backend/$migration" >>"$out/src/prior-code/backend/$migration"
extract "$new_sha" "$out/src/no-fence"
"$python_bin" - "$out/src/no-fence/backend/$migration" <<'EOF'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
text = path.read_text()
for fence in (
    '        op.execute("LOCK TABLE ai_payloads IN ACCESS EXCLUSIVE MODE NOWAIT")\n',
    '        op.execute("UPDATE ai_payloads SET expires_at = expires_at WHERE 0 = 1")\n',
):
    assert text.count(fence) == 1
    text = text.replace(fence, "        pass  # fence removed for the negative control\n")
path.write_text(text)
EOF
for tree in prior-code no-fence; do
    diff -u "$out/src/new/backend/$migration" "$out/src/$tree/backend/$migration" \
        >"$out/results/negative-$tree-migration.diff" || true
done
diff -u "$out/src/new/backend/app/queue.py" "$out/src/prior-code/backend/app/queue.py" \
    >"$out/results/negative-prior-code-queue.diff" || true
old="$out/src/old/backend"
new="$out/src/new/backend"
unset QINGSHI_AUTH_TEST_DATABASE QINGSHI_JPEG_GUARD_EVIDENCE
export PYTHONDONTWRITEBYTECODE=1

lab=$(mktemp -d /tmp/jpeg-p27-db.XXXXXX)
cleanup() {
    if [[ -s $lab/data/postmaster.pid ]]; then
        "$pgbin/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null
    fi
    rm -rf -- "$lab"
}
trap cleanup EXIT
"$pgbin/initdb" -D "$lab/data" -U jpeg -A trust --no-locale --encoding=UTF8 >"$out/postgresql-init.log" 2>&1
"$pgbin/pg_ctl" -D "$lab/data" -l "$out/postgresql-server.log" \
    -o "-h '' -k '$lab' -p 55447 -c unix_socket_permissions=0700" -w start >/dev/null
pg="postgresql+psycopg://jpeg@/postgres?host=$lab&port=55447"
{
    git -C "$repo" rev-parse "$old_sha" "$prior_sha" "$new_sha"
    "$pgbin/postgres" --version
    "$python_bin" --version
    sw_vers 2>/dev/null || uname -a
} >"$out/environment.txt"

status=0
suite() {  # label checkout database expect(pass|fail) [pytest args]
    local label=$1 dir=$2 db=$3 expect=$4
    shift 4
    [[ $# == 0 ]] && set -- tests
    local code=0
    (
        cd "$dir"
        if [[ $db == postgresql ]]; then export QINGSHI_AUTH_TEST_DATABASE="$pg"; fi
        export QINGSHI_JPEG_GUARD_EVIDENCE="$out/results/guard-$label.jsonl"
        "$python_bin" -B -m pytest -q -p no:cacheprovider -rs -rf \
            --basetemp="$out/tmp/$label" --junitxml="$out/tests/$label.xml" "$@"
    ) >"$out/tests/$label.log" 2>&1 || code=$?
    if { [[ $expect == pass ]] && ((code != 0)); } || { [[ $expect == fail ]] && ((code != 1)); }; then
        echo "$label: unexpected exit $code" >>"$out/tests/UNEXPECTED"
        status=1
    fi
    echo "$label exit=$code $(tail -1 "$out/tests/$label.log")"
}
suite candidate-sqlite "$new" sqlite pass
suite candidate-postgresql "$new" postgresql pass
guard=(tests/test_migration.py -k "downgrade_guard")
malformed=(tests/test_recognition_jpeg_payload.py -k "malformed")
for db in sqlite postgresql; do
    suite "negative-prior-code-guard-$db" "$out/src/prior-code/backend" "$db" fail "${guard[@]}"
    suite "negative-prior-code-malformed-$db" "$out/src/prior-code/backend" "$db" fail "${malformed[@]}"
    suite "negative-no-fence-guard-$db" "$out/src/no-fence/backend" "$db" fail "${guard[@]}"
done

for db in sqlite postgresql; do
    url=$pg
    [[ $db == sqlite ]] && url="sqlite:///$out/tmp/compat-$db.sqlite"
    (cd "$new" && "$python_bin" -B "$repo/docs/performance/evidence-recognition-jpeg-storage/compat.py" \
        drive --old "$old" --new "$new" --db "$url" --run "$out/tmp/compat-$db") \
        | tee "$out/results/compat-$db.txt" || status=1
    cp "$out/tmp/compat-$db/steps.jsonl" "$out/results/compat-$db-steps.jsonl"
    [[ $db == sqlite ]] && url="sqlite:///$out/tmp/compat-p27-$db.sqlite"
    (cd "$new" && "$python_bin" -B "$here/compat_p27.py" \
        drive --old "$old" --new "$new" --db "$url" --run "$out/tmp/compat-p27-$db") \
        | tee "$out/results/compat-p27-$db.txt" || status=1
    cp "$out/tmp/compat-p27-$db/steps.jsonl" "$out/results/compat-p27-$db-steps.jsonl"
done
(cd "$out" && find tests results -type f | sort | xargs shasum -a 256 >SHA256SUMS)
exit $status
