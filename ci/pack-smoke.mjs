import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ask = '@jackice/pi-ask';
const ui = '@jackice/pi-ui';
const packageDir = name => join('node_modules', name);
const manifest = name => JSON.parse(readFileSync(join(packageDir(name), 'package.json'), 'utf8'));
const askManifest = manifest(ask);
const uiManifest = manifest(ui);
for (const fields of [askManifest, uiManifest]) {
  for (const key of ['peerDependencies', 'peerDependenciesMeta', 'bundledDependencies', 'bundleDependencies']) {
    assert(!Object.hasOwn(fields, key), `${fields.name} must not declare ${key}`);
  }
}
assert.deepEqual(Object.keys(askManifest.dependencies), [ui]);
assert.deepEqual(Object.keys(uiManifest.dependencies), ['get-east-asian-width']);
assert.equal(uiManifest.version, '0.11.10');
assert.deepEqual(askManifest.pi.extensions, [askManifest.main]);
assert.deepEqual(readdirSync(packageDir(ask)).sort(), ['CHANGELOG.md', 'LICENSE', 'README.md', 'dist', 'package.json']);
const productionLock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
assert.deepEqual(Object.keys(productionLock).sort(), [
  '', packageDir(ask), packageDir(ui), packageDir('get-east-asian-width'),
]);
assert.equal(productionLock[packageDir(ui)].resolved, 'file:candidate.tgz');

const askEntry = import.meta.resolve(ask);
assert.equal(import.meta.resolve(ui, askEntry), import.meta.resolve(ui));
assert.equal(typeof (await import(ask)).default, 'function');
for (const [key, entry] of Object.entries(uiManifest.exports)) {
  assert(existsSync(join(packageDir(ui), entry.types)), `Missing declaration for ${key}`);
  await import(ui + key.slice(1));
}
console.log('Frozen production-only install, Ask entry, and all pi-ui exports: PASS');
