#!/usr/bin/env bash
# Rebuild this archive's raw results from a repository that has all commits.
#   PYTHON=/abs/python PGBIN=/abs/pg/bin bash run.sh NEW_OUTPUT_DIR
# PYTHON needs the locked backend dependencies (uv sync --frozen). The PostgreSQL
# cluster is temporary and listens only on a 0700 Unix socket. Exit 2: the
# output directory was refused and nothing was created.
set -euo pipefail
python_bin=${PYTHON:?set PYTHON to a Python with the backend dependencies}
pgbin=${PGBIN:?set PGBIN to the PostgreSQL bin directory}
old_sha=39eff7d5c8fab92c186e4884a10d2662f82d7058
# The P2-7 fix; 564f35a has the same backend.
prior_sha=3f5b13774f96326c25eed147980c2d4562f343b8
previous_sha=f3cdf05daef794edcf41852f79adeb02e76df037
new_sha=${NEW_SHA:-0cadebf7d43724ec072d5541af2ca0c42d48b8d1}
unset NEW_SHA  # the nested P2-7 rerun keeps its own default
here=$(cd -P "$(dirname "$0")" && pwd -P)
repo=$(cd -P "$(git -C "$here" rev-parse --show-toplevel)" && pwd -P)
perf="$repo/docs/performance"
first="$perf/evidence-recognition-jpeg-storage"
p27="$perf/evidence-recognition-jpeg-storage-p2-7"
# Same guard as the P2-7 run.sh: resolve, refuse with exit 2, create, then
# write only under this printed physical path.
out=$("$python_bin" "$p27/output_dir.py" "${1-}" "$repo") || exit
mkdir "$out/src" "$out/tests" "$out/results" "$out/tmp"
unset QINGSHI_AUTH_TEST_DATABASE QINGSHI_JPEG_GUARD_EVIDENCE
export PYTHONDONTWRITEBYTECODE=1
status=0
unexpected() {
    echo "$1" >>"$out/tests/UNEXPECTED"
    status=1
}
"$python_bin" "$here/snapshot.py" "$repo" >"$out/results/repo-before.txt"
for archive in "$first" "$p27" "$here"; do
    name=${archive##*/}
    (cd "$archive" && shasum -a 256 -c SHA256SUMS) >"$out/tests/sha256-$name.log" 2>&1 ||
        unexpected "SHA-256 mismatch in $name"
done

# 1. Output guard of the P2-7 run.sh and of this script: every path that
#    reaches the repository, archives included, is refused with exit 2.
ln -s "$p27" "$out/tmp/alias-link"
ln -s "$p27/not-yet" "$out/tmp/alias-dangling"
ln -s "$out/tmp/outside-dangling-target" "$out/tmp/outside-dangling"
cases=()
for archive in "$first" "$p27" "$here"; do
    name=${archive##*/}
    cases+=("missing-subdir:$name|$repo|$archive/new-run")
    cases+=("missing-nested:$name|$repo|$archive/new-run/inner")
    cases+=("archive-itself:$name|$repo|$archive")
done
cases+=("symlink-to-archive|$out|$out/tmp/alias-link/new-run")
cases+=("dangling-symlink-into-archive|$out|$out/tmp/alias-dangling")
cases+=("missing-parent-then-dotdot-outside|$out|$out/tmp/missing/../outside-created")
cases+=("dangling-symlink-outside|$out|$out/tmp/outside-dangling")
cases+=("symlink-then-dotdot|$out|$out/tmp/alias-link/../new-run")
cases+=("relative-from-archive|$p27|new-run")
cases+=("empty-argument|$out|")
if [[ $(cd -P /tmp && pwd -P) == /private/tmp && $repo == /private/tmp/* ]]; then
    cases+=("tmp-alias|$out|/tmp${repo#/private/tmp}/docs/performance/${p27##*/}/new-run")
fi
upper=$("$python_bin" -c 'import sys; print(sys.argv[1].upper())' "$repo")
if [[ $upper != "$repo" && -d $upper ]]; then
    cases+=("case-alias|$out|$upper/docs/performance/${p27##*/}/new-run")
fi
printf 'script\tcase\targument\texit\tresolved_target\tresolved_exists\tstderr\n' >"$out/results/output-guard.tsv"
for script in "$p27/run.sh" "$here/run.sh"; do
    for entry in "${cases[@]}"; do
        IFS='|' read -r label cwd arg <<<"$entry"
        resolved=""
        case $label in
            missing-parent-then-dotdot-outside) resolved="$out/tmp/outside-created" ;;
            dangling-symlink-outside) resolved="$out/tmp/outside-dangling-target" ;;
        esac
        code=0
        message=$(cd "$cwd" && PYTHON=$python_bin PGBIN=$pgbin bash "$script" "$arg" 2>&1 >/dev/null) || code=$?
        exists=no
        [[ ! -e $resolved && ! -L $resolved ]] || exists=yes
        printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "${script#"$perf/"}" "$label" "$arg" "$code" "$resolved" "$exists" "$message" \
            >>"$out/results/output-guard.tsv"
        [[ $code == 2 ]] || unexpected "guard $label via ${script#"$perf/"}: exit $code"
        [[ $exists == no ]] || unexpected "guard $label via ${script#"$perf/"}: created $resolved"
    done
done
"$python_bin" "$here/snapshot.py" "$repo" >"$out/results/repo-after-guard.txt"
cmp -s "$out/results/repo-before.txt" "$out/results/repo-after-guard.txt" ||
    unexpected "repository changed during the guard checks"

# 2. An independent output directory reruns the P2-7 archive script.
code=0
PYTHON=$python_bin PGBIN=$pgbin bash "$p27/run.sh" "$out/p27-rerun" >"$out/tests/p27-rerun.log" 2>&1 || code=$?
echo "p27-rerun exit=$code" | tee -a "$out/tests/p27-rerun.log"
[[ $code == 0 ]] || unexpected "P2-7 rerun exit $code"
"$python_bin" "$here/compare_junit.py" "$p27/tests" "$out/p27-rerun/tests" \
    >"$out/results/p27-rerun-junit.tsv" || unexpected "P2-7 rerun outcomes differ"

# 3. Regression of the new commit, negative controls, cross-version workers.
migration=migrations/versions/0021_recognition_jpeg_payload.py
extract() {  # sha directory
    mkdir -p "$2"
    # A file, not a pipe: bsdtar stops at the end marker and git gets SIGPIPE.
    git -C "$repo" archive -o "$2.tar" "$1" backend
    tar -x -f "$2.tar" -C "$2"
}
extract "$old_sha" "$out/src/old"
extract "$prior_sha" "$out/src/prior"
extract "$new_sha" "$out/src/new"
extract "$new_sha" "$out/src/prior-code"
git -C "$repo" show "$prior_sha:backend/app/queue.py" >"$out/src/prior-code/backend/app/queue.py"
diff -u "$out/src/new/backend/app/queue.py" "$out/src/prior-code/backend/app/queue.py" \
    >"$out/results/negative-prior-code-queue.diff" || true
extract "$new_sha" "$out/src/invalid-prior-code"
git -C "$repo" show "$previous_sha:backend/app/queue.py" >"$out/src/invalid-prior-code/backend/app/queue.py"
diff -u "$out/src/new/backend/app/queue.py" "$out/src/invalid-prior-code/backend/app/queue.py" \
    >"$out/results/negative-invalid-prior-code-queue.diff" || true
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
diff -u "$out/src/new/backend/$migration" "$out/src/no-fence/backend/$migration" \
    >"$out/results/negative-no-fence-migration.diff" || true
old="$out/src/old/backend"
new="$out/src/new/backend"

lab=$(mktemp -d /tmp/jpeg-p27f-db.XXXXXX)
cleanup() {
    if [[ -s $lab/data/postmaster.pid ]]; then
        "$pgbin/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null
    fi
    rm -rf -- "$lab"
}
trap cleanup EXIT
"$pgbin/initdb" -D "$lab/data" -U jpeg -A trust --no-locale --encoding=UTF8 >"$out/postgresql-init.log" 2>&1
"$pgbin/pg_ctl" -D "$lab/data" -l "$out/postgresql-server.log" \
    -o "-h '' -k '$lab' -p 55449 -c unix_socket_permissions=0700" -w start >/dev/null
pg="postgresql+psycopg://jpeg@/postgres?host=$lab&port=55449"
{
    git -C "$repo" rev-parse "$old_sha" "$prior_sha" "$previous_sha" "$new_sha" HEAD
    "$pgbin/postgres" --version
    "$python_bin" --version
    sw_vers 2>/dev/null || uname -a
} >"$out/environment.txt"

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
        unexpected "$label: exit $code"
    fi
    echo "$label exit=$code $(tail -1 "$out/tests/$label.log")"
}
all_failed() {  # junit expected-count
    "$python_bin" - "$1" "$2" <<'EOF' || unexpected "$1: not every selected test failed"
import sys, xml.etree.ElementTree as ET
suite = ET.parse(sys.argv[1]).getroot().find("testsuite")
total, failed = int(suite.get("tests")), int(suite.get("failures")) + int(suite.get("errors"))
print(sys.argv[1].rsplit("/", 1)[-1], "tests", total, "failed", failed)
sys.exit(0 if total == failed == int(sys.argv[2]) else 1)
EOF
}
suite candidate-sqlite "$new" sqlite pass
suite candidate-postgresql "$new" postgresql pass
protocol=(tests/test_recognition_jpeg_payload.py -k
    "malformed and (description or mime_not_jpeg or sha256_uppercase or sha256_not_hex or sha256_short or sha256_mismatch)")
invalid=(tests/test_recognition_jpeg_payload.py -k "malformed and invalid_jpeg")
guard=(tests/test_migration.py -k "downgrade_guard")
for db in sqlite postgresql; do
    suite "negative-prior-code-protocol-$db" "$out/src/prior-code/backend" "$db" fail "${protocol[@]}"
    all_failed "$out/tests/negative-prior-code-protocol-$db.xml" 16
    suite "negative-invalid-prior-code-$db" "$out/src/invalid-prior-code/backend" "$db" fail "${invalid[@]}"
    all_failed "$out/tests/negative-invalid-prior-code-$db.xml" 2
    suite "negative-no-fence-guard-$db" "$out/src/no-fence/backend" "$db" fail "${guard[@]}"
done
for db in sqlite postgresql; do
    url=$pg
    [[ $db == sqlite ]] && url="sqlite:///$out/tmp/compat-$db.sqlite"
    (cd "$new" && "$python_bin" -B "$first/compat.py" \
        drive --old "$old" --new "$new" --db "$url" --run "$out/tmp/compat-$db") \
        | tee "$out/results/compat-$db.txt" || unexpected "compat $db"
    cp "$out/tmp/compat-$db/steps.jsonl" "$out/results/compat-$db-steps.jsonl"
    [[ $db == sqlite ]] && url="sqlite:///$out/tmp/compat-p27-$db.sqlite"
    (cd "$new" && "$python_bin" -B "$p27/compat_p27.py" \
        drive --old "$old" --new "$new" --db "$url" --run "$out/tmp/compat-p27-$db") \
        | tee "$out/results/compat-p27-$db.txt" || unexpected "compat_p27 $db"
    cp "$out/tmp/compat-p27-$db/steps.jsonl" "$out/results/compat-p27-$db-steps.jsonl"
done

# 4. Dispatch cost of the added schema and digest checks (same batch as the
#    first archive, PostgreSQL, two alternating rounds of 5 per image).
(cd "$new" && PYTHONPATH=. "$python_bin" -B "$first/measure.py" gen --out "$out/tmp/images")
cp "$out/tmp/images/manifest.json" "$out/results/images-manifest.json"
for round in 1 2; do
    for version in prior new; do
        (cd "$out/src/$version/backend" && PYTHONPATH=. "$python_bin" -B "$first/measure.py" timing \
            --images "$out/tmp/images" --db "$pg" --reps 5 --version "$version" \
            --run "$out/tmp/timing-$version-r$round" --out "$out/results/timing-pg-$version-r$round.json")
    done
done
"$python_bin" - "$out/results" <<'EOF' | tee "$out/results/timing-summary.tsv" || unexpected "timing summary"
import json, statistics, sys
from pathlib import Path
folder = Path(sys.argv[1])
runs = {v: [json.loads(p.read_text()) for p in sorted(folder.glob(f"timing-pg-{v}-r*.json"))] for v in ("prior", "new")}
labels = list(runs["new"][0]["per_image"])
print("image\tdispatch_prior_ms\tdispatch_new_ms\tprepare_prior_ms\tprepare_new_ms\tsamples\tupstream_equal")
same = True
for label in labels:
    def med(version, key):
        return statistics.median(v for r in runs[version] for v in r["per_image"][label][key])
    up = {v: {s for r in runs[v] for s in r["per_image"][label]["upstream_sha256"]} for v in runs}
    equal = up["prior"] == up["new"] and len(up["new"]) == 1
    same = same and equal
    n = sum(len(r["per_image"][label]["dispatch_ms"]) for r in runs["new"])
    print(f"{label}\t{med('prior','dispatch_ms'):.1f}\t{med('new','dispatch_ms'):.1f}\t"
          f"{med('prior','prepare_ms'):.1f}\t{med('new','prepare_ms'):.1f}\t{n}\t{equal}")
sys.exit(0 if same else 1)
EOF

# 5. Nothing in the repository, the archives included, changed during the run.
"$python_bin" "$here/snapshot.py" "$repo" >"$out/results/repo-after.txt"
cmp -s "$out/results/repo-before.txt" "$out/results/repo-after.txt" ||
    unexpected "repository changed during the run"
(cd "$out" && find tests results -type f | sort | xargs shasum -a 256 >SHA256SUMS)
[[ -e $out/tests/UNEXPECTED ]] && status=1
exit $status
