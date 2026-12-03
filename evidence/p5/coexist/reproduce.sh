#!/usr/bin/env bash
# From pi-ask, with Pi 1.7.0, Node and uv on PATH:
# bash evidence/p5/coexist/reproduce.sh /path/to/pi-ui-0.10.0.tgz /tmp/a18-evidence
# Raw terminal.ansi contains terminal control sequences; read frames.txt for the decoded frames.
set -euo pipefail

ui=$(realpath "${1:?Supply the pi-ui 0.10.0 candidate tarball}")
output=${2:?Supply an empty evidence directory}
mkdir -p "$output"
output=$(cd "$output" && pwd)
cd "$(dirname "$0")/../../.."
repo=$PWD

pi=$(realpath "$(command -v pi)")
export PI_ASK_HOST_TYPES=$(cd "$(dirname "$pi")/../.." && pwd)
work=$(mktemp -d /tmp/pi-ask-coexist.XXXXXX)
trap 'rm -rf "$work"' EXIT
bash scripts/perf-prepare.sh "$ui" "$work/candidate"
ask="$work/candidate/install/jackice-pi-ask-0.1.0.tgz"
mkdir "$work/packages"
(
    cd "$work/packages"
    npm install --save-exact --ignore-scripts --no-audit --no-fund --legacy-peer-deps \
        "$ui" "$ask" @jackice/pi-prompt@0.3.0 @jackice/pi-session-todo@0.1.2 \
        @jackice/pi-tool-ui@1.2.6 @jackice/pi-approval-gate@0.2.0 @jackice/pi-annotate@0.3.3 typebox@1.3.27
)
uv run --no-project --with pyte==0.8.2 python "$repo/tests/pty/coexist.py" "$work/packages" "$output"
shasum -a 256 "$ui" "$ask" "$pi" > "$output/sha256.txt"
