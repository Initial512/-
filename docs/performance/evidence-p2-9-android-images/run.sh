#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARCHIVE_JSON="$SCRIPT_DIR/results-p2-9-android-images.json"
ROUNDS="${PROBE_ROUNDS:-5}"

if [ "${1:-}" = "" ]; then
  OUT_DIR="$(mktemp -d /tmp/qingshi-p2-9-repro.XXXXXX)"
  OUT_JSON="$OUT_DIR/results-p2-9-android-images.json"
else
  OUT_JSON="$1"
fi

# Never overwrite the archived evidence JSON or any existing file.
if [ -e "$OUT_JSON" ]; then
  echo "ERROR: refusing to overwrite existing file: $OUT_JSON" >&2
  echo "Omit the output argument to write to a fresh temp directory, or pass a new non-existent path." >&2
  exit 1
fi

if [ "$OUT_JSON" = "$ARCHIVE_JSON" ]; then
  echo "ERROR: refusing to write directly to the archived evidence path: $ARCHIVE_JSON" >&2
  exit 1
fi

mkdir -p "$(dirname "$OUT_JSON")"

find_jar() {
  local pattern="$1"
  local found
  found=$(find "$HOME/.gradle/caches/9.4.1/transforms" -name "$pattern" 2>/dev/null | head -n 1 || true)
  if [ -z "$found" ]; then
    found=$(find "$HOME/.gradle/caches" -name "$pattern" 2>/dev/null | head -n 1 || true)
  fi
  if [ -z "$found" ]; then
    echo "ERROR: could not find $pattern in ~/.gradle/caches" >&2
    exit 1
  fi
  printf '%s' "$found"
}

IMAGEPIPELINE_BASE="$(find_jar 'imagepipeline-base-3.7.0-runtime.jar')"
IMAGEPIPELINE="$(find_jar 'imagepipeline-3.7.0-runtime.jar')"
FBCORE="$(find_jar 'fbcore-3.7.0-runtime.jar')"
MIDDLEWARE="$(find_jar 'middleware-3.7.0-runtime.jar')"
ANDROIDX_CORE="$(find_jar 'core-1.*-runtime.jar')"
KOTLIN_STDLIB="$(find "$HOME/.gradle/caches/modules-2/files-2.1/org.jetbrains.kotlin/kotlin-stdlib" -name 'kotlin-stdlib-2.*.jar' 2>/dev/null | sort | tail -n 1)"
ANDROID_JAR="${ANDROID_HOME:-$HOME/Android/sdk}/platforms/android-37.0/android.jar"

if [ ! -f "$ANDROID_JAR" ]; then
  ANDROID_JAR=$(find "${ANDROID_HOME:-$HOME/Android/sdk}/platforms" -name "android.jar" | sort | tail -n 1)
fi

CP="$IMAGEPIPELINE_BASE:$IMAGEPIPELINE:$FBCORE:$MIDDLEWARE:$ANDROIDX_CORE:$KOTLIN_STDLIB:$ANDROID_JAR"
BUILD_DIR="$(mktemp -d /tmp/p2-9-fresco-probe-build.XXXXXX)"
trap 'rm -rf "$BUILD_DIR"' EXIT

javac -cp "$CP" -d "$BUILD_DIR" "$SCRIPT_DIR/FrescoDecodeProbe.java"
java -Djava.awt.headless=true -cp "$BUILD_DIR:$CP" FrescoDecodeProbe "$ROUNDS" > "$OUT_JSON"
echo "Wrote independent probe results to: $OUT_JSON"
echo "SHA-256: $(shasum -a 256 "$OUT_JSON" | awk '{print $1}')"
echo "Generate report into a fresh independent directory via:"
echo "  node \"$SCRIPT_DIR/generate-report.mjs\" \"$OUT_JSON\""
echo "Or specify a separate output path via:"
echo "  node \"$SCRIPT_DIR/generate-report.mjs\" \"$OUT_JSON\" \"$(dirname "$OUT_JSON")/report.md\""
