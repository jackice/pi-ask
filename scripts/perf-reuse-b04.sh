#!/usr/bin/env bash
set -euo pipefail

install=${1:?Usage: perf-reuse-b04.sh INSTALL PI_UI_ROOT OUTPUT.json.zst}
ui=${2:?Supply the pi-ui checkout containing the existing ask benchmark}
out=${3:?Supply the raw compressed output path}
# Retarget only imports; use the existing fixtures/statistics unchanged against the installed tarball.
fixture="$install/perf-existing-b04-$$.mts"
trap 'rm -f "$fixture"' EXIT
sed -e "s|'../src/core/theme.js'|'@jackice/pi-ui/core/theme'|" \
    -e "s|'../src/views/ask.js'|'@jackice/pi-ui/views/ask'|" \
    -e "s|'../src/views/ask-result.js'|'@jackice/pi-ui/views/ask-result'|" \
    "$ui/scripts/ask-bench.ts" > "$fixture"
node "$fixture" | zstd -q -T1 -c > "$out"
