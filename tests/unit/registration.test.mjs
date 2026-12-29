import assert from 'node:assert/strict';
import test from 'node:test';
import register from '../../src/index.ts';

function boot(mode, existing = [], hasUI = mode === 'tui') {
  const handlers = new Map();
  const tools = [];
  register({
    on(name, handler) { handlers.set(name, handler); },
    getAllTools() { return existing; },
    registerTool(tool) { tools.push(tool); },
  });
  const start = () => handlers.get('session_start')({}, { mode, hasUI, ui: {} });
  start();
  return { tools, start };
}

test('A13/A23 仅在可交互 TUI 注册一个顺序执行的 model-only ask，不覆盖已有工具', () => {
  for (const mode of ['print', 'rpc', 'json']) assert.deepEqual(boot(mode).tools, []);
  assert.deepEqual(boot('tui', [], false).tools, []);
  assert.deepEqual(boot('tui', [{ name: 'ask' }]).tools, []);
  const [tool, ...extra] = boot('tui').tools;
  assert.deepEqual(extra, []);
  assert.equal(tool.name, 'ask');
  assert.equal(tool.exposure, 'model-only');
  assert.equal(tool.executionMode, 'sequential');
  assert.equal(tool.renderShell, 'self');
});

test('A07/A13 非交互调用和非法参数不进入问答界面', async () => {
  const [tool] = boot('tui').tools;
  const ui = { custom() { assert.fail('不应打开界面'); } };
  const unavailable = await tool.execute('fixture', {}, undefined, undefined, { mode: 'rpc', hasUI: true, ui });
  assert.deepEqual(JSON.parse(unavailable.content[0].text), { status: 'unavailable', code: 'unsupported_mode' });
  const invalid = await tool.execute('fixture', { questions: [] }, undefined, undefined, { mode: 'tui', hasUI: true, ui });
  assert.equal(invalid.isError, true);
  assert.deepEqual(JSON.parse(invalid.content[0].text), { status: 'invalid', code: 'invalid_count', path: 'questions' });
});

test('A11/A12 new session recovers a quarantined surface without registering ask again', async () => {
  const existing = [];
  const { tools, start } = boot('tui', existing);
  const [tool] = tools;
  existing.push({ name: 'ask' });
  const params = { questions: [{ id: 'q', question: 'Fixture?', type: 'text' }] };
  const ctx = { mode: 'tui', hasUI: true, ui: {
    async custom(factory) {
      factory({ terminal: { columns: 80, rows: 24 } }, {}, {}, () => {});
      throw new Error('fixture');
    },
  } };
  const execute = async () => JSON.parse((await tool.execute('fixture', params, undefined, undefined, ctx)).content[0].text);
  assert.deepEqual(await execute(), { status: 'failed', code: 'host_error' });
  assert.deepEqual(await execute(), { status: 'unavailable', code: 'surface_unavailable' });
  start();
  assert.equal(tools.length, 1);
  assert.deepEqual(await execute(), { status: 'failed', code: 'host_error' });
});

test('A07 参数验证抛错时返回结构化 invalid，且不泄露异常内容', async () => {
  const [tool] = boot('tui').tools;
  const ui = { custom() { assert.fail('不应打开界面'); } };
  const params = { questions: [{ id: 'q', question: 'Q?', type: 'text' }] };
  Object.defineProperty(params.questions[0], 'id', { enumerable: true, get() { throw new Error('private getter error'); } });
  const invalid = await tool.execute('fixture', params, undefined, undefined, { mode: 'tui', hasUI: true, ui });
  assert.equal(invalid.isError, true);
  assert.deepEqual(JSON.parse(invalid.content[0].text), { status: 'invalid', code: 'expected_object', path: 'questions' });
  assert.doesNotMatch(invalid.content[0].text, /private getter error/);
});
