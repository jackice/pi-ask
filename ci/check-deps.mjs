import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';

const ui = '@jackice/pi-ui';
const host = '@earendil-works/pi-coding-agent';
const boundary = new Set(['history', 'host', 'index']);
for (const dir of ['src', 'dist']) {
  const files = new Set(readdirSync(dir, { recursive: true }));
  for (const file of files) {
    if (!/\.[jt]s$/.test(file)) continue;
    const path = join(dir, file);
    const { importedFiles, referencedFiles, typeReferenceDirectives } = ts.preProcessFile(readFileSync(path, 'utf8'), true, true);
    const typeBoundary = file.endsWith('.ts') && boundary.has(file.replace(/(?:\.d)?\.ts$/, ''));
    for (const { fileName } of [...importedFiles, ...referencedFiles, ...typeReferenceDirectives]) {
      const relative = fileName.startsWith('./') || fileName.startsWith('../');
      const target = relative ? normalize(join(dirname(file), fileName)) : '';
      const local = files.has(target) ||
        (file.endsWith('.d.ts') && files.has(target.replace(/\.[jt]s$/, '.d.ts')));
      assert(local || fileName === ui || (fileName === host && typeBoundary), `${path}: unexpected dependency ${fileName}`);
    }
  }
}
console.log('Ask source/declaration boundaries and emitted runtime imports: PASS');
