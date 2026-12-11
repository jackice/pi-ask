#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd -P)
phase=${1:-}
case $phase in
  check|coverage|test|typecheck|build|test:integration|test:pty|check:deps) ;;
  bench)
    shift
    exec uv run --no-project --with pyte==0.8.2 python "$root/scripts/perf_pty.py" "$@"
    ;;
  *) echo "Usage: bash scripts/ci.sh {check|coverage|test|typecheck|build|test:integration|test:pty|check:deps|bench}" >&2; exit 2 ;;
esac

candidate=$root/evidence/p6/0.11.6/artifacts/jackice-pi-ui-0.11.6.tgz
printf '%s  %s\n' f609cf7c92cf4b4f46ea068d4037bdeef6747b5d01776346cabd10551aeaae6b "$candidate" | shasum -a 256 -c

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
work=$(cd "$work" && pwd -P)
mkdir "$work/ci" "$work/project"
cp "$root"/ci/package{,-lock}.json "$root/ci/check-deps.mjs" "$work/ci/"
cp "$candidate" "$work/ci/candidate.tgz"
(cd "$work/ci" && npm ci --ignore-scripts --no-audit --no-fund)
cp -R "$root"/{src,tests,package.json,tsconfig.json,README.md,LICENSE} "$work/project/"
ln -s "$work/ci/node_modules" "$work/project/node_modules"
cd "$work/project"

unit=(tests/unit/{schema,state,controller,result,fuzz,pty-contract}.test.mjs)
integration=(tests/unit/{registration,host,history}.test.mjs)

coverage() {
  local group=$1 lines=$2 branches=$3 status=0 file
  shift 3
  local includes=() files=()
  while [[ $1 != -- ]]; do
    file="src/$1.ts"
    files+=("$file")
    includes+=("--test-coverage-include=$file")
    shift
  done
  shift
  echo "== $group coverage (line >= $lines%, branch >= $branches% per file) =="
  node --test --experimental-test-coverage "${includes[@]}" \
    --test-reporter=spec --test-reporter-destination=stdout \
    --test-reporter=lcov --test-reporter-destination="$work/$group.lcov" "$@" || status=1
  node "$root/ci/check-coverage.mjs" "$work/$group.lcov" "$lines" "$branches" "${files[@]}" || status=1
  return "$status"
}

pack_smoke() {
  mkdir "$work/smoke"
  local archive
  archive=$(npm pack --ignore-scripts --pack-destination "$work/smoke" --quiet)
  (
    cd "$work/smoke"
    cp "$work/ci/"{package.json,package-lock.json,candidate.tgz} .
    cp "$root/ci/pack-smoke.mjs" .
    # 在冻结的生产依赖图中追加刚打包的 Ask，不访问 registry。
    npm pkg delete devDependencies
    npm install --offline --package-lock-only --ignore-scripts --no-audit --no-fund "./$archive"
    npm ci --offline --omit=dev --ignore-scripts --no-audit --no-fund
    node --experimental-import-meta-resolve pack-smoke.mjs
  )
}

check_deps() {
  node "$work/ci/check-deps.mjs"
  pack_smoke
}

case $phase in
  typecheck|build) npm run "$phase" ;;
  test) node --test "${unit[@]}" "${integration[@]}" ;;
  test:integration) node --test "${integration[@]}" ;;
  check:deps)
    npm run build
    check_deps
    ;;
  check)
    npm run typecheck
    npm run build
    check_deps
    ;;
  coverage)
    status=0
    coverage core 95 90 schema state controller result -- "${unit[@]}" || status=1
    coverage adapter 85 80 index host history editor -- "${integration[@]}" "${unit[@]}" || status=1
    exit "$status"
    ;;
  test:pty)
    npm run build
    pack_smoke
    mkdir "$work/home"
    pi_env=(env -i "HOME=$work/home" "PATH=$work/ci/node_modules/.bin:$PATH" PI_TELEMETRY=0 PI_OFFLINE=1)
    "${pi_env[@]}" pi --version
    python3 -m venv "$work/python"
    "$work/python/bin/python" -m pip install --disable-pip-version-check --no-deps pyte==0.8.2 wcwidth==0.2.13
    "${pi_env[@]}" PI_EXPECT_VERSION=1.7.0 \
      PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      PI_ASK_PAD_EVIDENCE="${PI_ASK_PAD_EVIDENCE:-$work/ask-pad}" \
      "$work/python/bin/python" tests/pty/ask-pad.py
    "${pi_env[@]}" python3 tests/pty/controller.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/headless.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      PI_ASK_EXPORT="$work/ask.html" python3 tests/pty/product.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/acceptance.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/history.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/session.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/duplicate.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/a11.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/a18.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/resume.py
    "${pi_env[@]}" PI_ASK_TEST_ENTRY="$work/smoke/node_modules/@jackice/pi-ask/dist/index.js" \
      python3 tests/pty/a10.py
    ;;
esac
