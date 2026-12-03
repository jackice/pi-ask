#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [install, output] = process.argv.slice(2);
assert.ok(install && output, 'usage: perf-history.mjs <install> <output.json>');
const manifest = JSON.parse(readFileSync(`${install}/node_modules/@jackice/pi-ui/package.json`, 'utf8'));
assert.equal(manifest.name, '@jackice/pi-ui');
const { AskResultView } = await import(pathToFileURL(`${install}/node_modules/@jackice/pi-ui/dist/index.js`).href);
const theme = { fg: (_tone, value) => value, bold: (value) => value };

const question = (i) => ({
  id: `q${i}`,
  question: `Question ${i}?`,
  answers: [
    { kind: 'option', text: 'Choice A', note: 'A note that stays short.' },
    { kind: 'option', text: 'Choice B' },
  ],
});
const submitted = (count) => ({ status: 'submitted', questions: Array.from({ length: count }, (_, i) => question(i)) });
const terminals = ['discuss', 'cancelled', 'unavailable', 'busy', 'invalid', 'failed'].map((status) => ({
  status, questions: [], message: `Terminal ${status}`, expanded: false, framed: true,
}));

const results = [];
function measure(name, viewModel, width, limit = 2) {
  for (const cold of [false, true]) {
    const view = new AskResultView(theme, viewModel);
    const samples = [];
    for (let i = 0; i < 1100; i++) {
      if (cold) view.invalidate();
      if (i < 100) { view.render(width); continue; }
      const start = performance.now();
      view.render(width);
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(0.95 * samples.length) - 1];
    results.push({ name: `${name}/${cold ? 'cold' : 'warm'}`, width, p95, limit, samples });
  }
}

for (const count of [1, 3]) {
  for (const width of [80, 120]) {
    for (const expanded of [false, true]) {
      measure(`submitted/${count}/${width}/${expanded ? 'expanded' : 'compact'}`, { ...submitted(count), expanded, framed: true }, width);
    }
  }
}
for (const terminal of terminals) {
  for (const width of [80, 120]) {
    for (const expanded of [false, true]) {
      measure(`${terminal.status}/${width}/${expanded ? 'expanded' : 'compact'}`, { ...terminal, expanded }, width);
    }
  }
}

writeFileSync(output, `${JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, results }, null, 2)}\n`);
const failed = results.filter(({ p95, limit }) => p95 > limit);
console.log(JSON.stringify({ fixtures: results.length, maxP95: Math.max(...results.map(({ p95 }) => p95)), failed }, null, 2));
process.exitCode = failed.length ? 1 : 0;
