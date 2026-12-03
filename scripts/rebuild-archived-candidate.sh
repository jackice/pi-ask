#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
evidence=$PWD/evidence/p6/0.10.0
host=${PI_ASK_HOST_TYPES:?Set PI_ASK_HOST_TYPES to the locked pi-coding-agent 1.7.0 package directory}
host=$(cd "$host" && pwd)
[[ $(shasum -a 256 "$host/dist/bundle/cli.js" | cut -d ' ' -f 1) == e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774 ]]
[[ $(shasum -a 256 "$evidence/source-inputs.tar.xz" | cut -d ' ' -f 1) == 2671384c40d6ce325fce88f4beae97cc1cb17ff0d4652cb7c4d26815fd5f0582 ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -xJf "$evidence/source-inputs.tar.xz" -C "$work"

(
  cd "$work/pi-ui"
  pnpm install --frozen-lockfile
  pnpm build
  npm pack --ignore-scripts --pack-destination "$work" --quiet
)
ui=jackice-pi-ui-0.10.0.tgz
cmp "$work/$ui" "$evidence/artifacts/$ui"

(cd "$work/ask-build" && npm ci --ignore-scripts --no-audit --no-fund)
modules=$work/ask-build/node_modules
mkdir -p "$modules/@jackice/pi-ui" "$modules/@earendil-works"
tar -xzf "$work/$ui" --strip-components=1 -C "$modules/@jackice/pi-ui"
ln -s "$host" "$modules/@earendil-works/pi-coding-agent"
ln -s "$modules" "$work/pi-ask/node_modules"
(
  cd "$work/pi-ask"
  npm run build
  npm pack --ignore-scripts --pack-destination "$work" --quiet
)
ask=jackice-pi-ask-0.1.0.tgz
cmp "$work/$ask" "$evidence/artifacts/$ask"
(cd "$work" && shasum -a 256 "$ui" "$ask")
