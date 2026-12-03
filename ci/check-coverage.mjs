import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [report, lineFloor, branchFloor, ...files] = process.argv.slice(2);
const records = new Map();
let current;
for (const line of readFileSync(report, 'utf8').split(/\r?\n/)) {
  const colon = line.indexOf(':');
  if (colon < 0) continue;
  const key = line.slice(0, colon);
  const value = line.slice(colon + 1);
  if (key === 'SF') {
    current = new Map();
    records.set(value, current);
  } else if (current && (key === 'LH' || key === 'LF' || key === 'BRH' || key === 'BRF')) {
    current.set(key, Number(value));
  }
}

for (const file of files) {
  const record = records.get(file);
  assert(record, `Missing coverage for ${file}`);
  for (const [metric, hitKey, foundKey, floor] of [
    ['line', 'LH', 'LF', Number(lineFloor)],
    ['branch', 'BRH', 'BRF', Number(branchFloor)],
  ]) {
    const hit = record.get(hitKey);
    const found = record.get(foundKey);
    assert(Number.isInteger(hit) && Number.isInteger(found) && found > 0 && hit >= 0 && hit <= found,
      `Invalid ${metric} coverage for ${file}: ${hit}/${found}`);
    // Compare exact counts; rounded output at a threshold must not pass.
    if (hit * 100 < floor * found) {
      console.error(`${file}: ${metric} coverage ${(100 * hit / found).toFixed(2)}% (${hit}/${found}) below ${floor}%`);
      process.exitCode = 1;
    }
  }
}
