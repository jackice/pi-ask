#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
ui=${1:?Supply the actual pi-ui candidate tarball}
ui=$(cd "$(dirname "$ui")" && pwd)/$(basename "$ui")
work=${2:?Supply a new disposable directory}
host=${PI_ASK_HOST_TYPES:?Set PI_ASK_HOST_TYPES to the installed Pi 1.7.0 package directory}
host=$(cd "$host" && pwd)
node -e 'require("node:assert/strict").equal(require(process.argv[1]).version, "1.7.0")' "$host/package.json"
mkdir "$work"
work=$(cd "$work" && pwd)
mkdir "$work/build" "$work/install"
cp -R src package.json tsconfig.json README.md LICENSE "$work/build/"
cp scripts/perf-baseline.ts "$work/install/"
cd "$work/build"
npm install --ignore-scripts --no-audit --no-fund --no-save "$ui"
mkdir -p node_modules/@earendil-works
ln -s "$host" node_modules/@earendil-works/pi-coding-agent
npm run build
ask=$(npm pack --pack-destination "$work/install" --quiet)
cd "$work/install"
npm install --ignore-scripts --no-audit --no-fund "$ui" "./$ask"
shasum -a 256 "$ui" "$ask"
