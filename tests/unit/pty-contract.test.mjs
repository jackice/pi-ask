import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('E01 留白 PTY 夹具不从开发机绝对路径导入辅助模块', () => {
  const source = readFileSync(new URL('../pty/ask-pad.py', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /sys\.path\.(?:insert|append)\([^)]*['"](?:\/|[A-Za-z]:[\\/])/u);
});
