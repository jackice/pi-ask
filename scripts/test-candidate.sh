#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
root=$PWD
ui=${1:?Supply the actual pi-ui candidate tarball}
ui=$(cd "$(dirname "$ui")" && pwd)/$(basename "$ui")
host=${PI_ASK_HOST_TYPES:?Set PI_ASK_HOST_TYPES to the installed Pi 1.7.0 pi-coding-agent package directory}
host=$(cd "$host" && pwd)
node -e 'require("node:assert/strict").equal(require(process.argv[1]).version, "1.7.0")' "$host/package.json"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/build" "$work/install"
cp -R src package.json tsconfig.json README.md CHANGELOG.md LICENSE "$work/build/"
cd "$work/build"
npm install --ignore-scripts --no-audit --no-fund --no-save "$ui"
mkdir -p node_modules/@earendil-works
ln -s "$host" node_modules/@earendil-works/pi-coding-agent
npm run build
ask=$(npm pack --pack-destination "$work/install" --quiet)
cd "$work/install"
npm install --ignore-scripts --no-audit --no-fund "$ui" "./$ask"
node --experimental-import-meta-resolve --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const askEntry = import.meta.resolve('@jackice/pi-ask');
const candidate = import.meta.resolve('@jackice/pi-ui');
const resolved = import.meta.resolve('@jackice/pi-ui', askEntry);
assert.equal(realpathSync(fileURLToPath(resolved)), realpathSync(fileURLToPath(candidate)));
assert.equal(typeof JSON.parse(readFileSync('node_modules/@jackice/pi-ask/package.json', 'utf8')).dependencies['@jackice/pi-ui'], 'string');
for (const file of ['README.md', 'LICENSE']) assert(existsSync(`node_modules/@jackice/pi-ask/${file}`), file);
for (const name of ['pi-ask', 'pi-ui']) {
  const manifest = JSON.parse(readFileSync(`node_modules/@jackice/${name}/package.json`, 'utf8'));
  assert(!Object.hasOwn(manifest, 'peerDependencies'));
  assert(!Object.hasOwn(manifest, 'peerDependenciesMeta'));
  assert(!Object.keys(manifest.dependencies).some((key) => key.startsWith('@earendil-works/')));
  await import(`@jackice/${name}`);
}
assert(!existsSync('node_modules/@earendil-works'));
JS
shasum -a 256 "$ui" "$ask"
PI_ASK_TEST_ENTRY="$work/install/node_modules/@jackice/pi-ask/dist/index.js" python3 "$root/tests/pty/product.py"
