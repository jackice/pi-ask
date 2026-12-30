import assert from 'node:assert/strict';
import test from 'node:test';
import { runAsk } from '../../src/controller.ts';
import { AskView } from '@jackice/pi-ui';
import { createAskHost } from '../../src/host.ts';

const enter = '\r';
const escape = '\x1b';
const paste = text => `\x1b[200~${text}\x1b[201~`;
const textQuestions = [{ id: 'text', question: 'Any extra requirements?', type: 'text' }];
const optionQuestions = [{
  id: 'db', question: 'Which database?', type: 'single', recommended: [0],
  options: [{ label: 'SQLite' }, { label: 'PostgreSQL' }],
}];
const cancelled = { status: 'cancelled' };
const hostError = { status: 'failed', code: 'host_error' };

function session({ surface = {}, columns = 80, rows = 24, matches = () => false, ...hooks } = {}) {
  const terminal = { columns, rows };
  const shown = Promise.withResolvers();
  const closed = Promise.withResolvers();
  let component;
  let requested = false;
  let opens = 0;
  let renders = 0;
  const ctx = { ui: {
    custom(factory, options) {
      assert.notEqual(options?.overlay, true);
      opens++;
      hooks.custom?.();
      const next = factory({ terminal, requestRender() { renders++; hooks.requestRender?.(); } }, {
        fg: (_tone, text) => text, bold: text => text,
      }, { matches }, () => {
        hooks.done?.();
        assert.equal(requested, false, '只请求关闭一次');
        requested = true;
        component?.dispose();
      });
      // Pi 先执行 factory，只在之后且未关闭时将组件置于输入位置。
      queueMicrotask(() => {
        if (!requested) {
          component = next;
          component.focused = true;
        }
        shown.resolve();
      });
      return closed.promise;
    },
  } };
  const host = createAskHost(ctx, surface);
  return {
    surface, host, terminal,
    get opens() { return opens; },
    get renders() { return renders; },
    get requested() { return requested; },
    get mounted() { return component !== undefined; },
    ready: shown.promise,
    close: () => closed.resolve(),
    reject: () => closed.reject(new Error('private host exception')),
    focus(value) { component.focused = value; },
    key(data) { component.handleInput(data); },
    frame(width = terminal.columns) { return component.render(width); },
    remove() { component.dispose(); },
  };
}

test('A16 blank and omitted headers have distinguishable navigation labels', async () => {
  const ui = session();
  const run = runAsk(ui.host, [{ ...textQuestions[0], header: '   ' }, optionQuestions[0]]);
  await ui.ready;
  const first = ui.frame().join('\n');
  assert.doesNotMatch(first, /Go to/);
  assert.match(first, /\[Q1\]/);
  assert.match(first, /Q2/);
  ui.key('\x1b[C');
  const second = ui.frame().join('\n');
  assert.match(second, /Q1/);
  assert.match(second, /\[Q2\]/);
  assert.match(second, /Which database\?/);
  ui.key('\x1b[D');
  assert.match(ui.frame().join('\n'), /\[Q1\]/);
  ui.key(escape);
  ui.close();
  assert.deepEqual(await run, cancelled);
});

test('A21 Kitty Enter repeat does not send a saved discussion', async () => {
  const ui = session();
  const run = runAsk(ui.host, textQuestions);
  await ui.ready;
  ui.key('?');
  ui.key(paste('discussion draft'));
  ui.key('\t');
  ui.key('\x1b[13;1:1u');
  ui.key('\x1b[13;1:2u');
  assert.equal(ui.requested, false);
  ui.key('\x1b[13;1:1u');
  ui.close();
  assert.deepEqual(await run, { status: 'discuss', text: 'discussion draft' });
});

function resultJson(outcome) {
  assert.equal(outcome.status, 'submitted');
  return JSON.parse(outcome.result.content[0].text);
}

for (const [columns, rows] of [[39, 12], [40, 11]]) {
  test(`A14 rejects a ${columns}×${rows} initial viewport without installing a component`, async () => {
    const ui = session({ columns, rows });
    const pending = runAsk(ui.host, optionQuestions);
    await ui.ready;
    assert.equal(ui.host.viewportTooSmall, true);
    assert.equal(ui.requested, true);
    assert.equal(ui.mounted, false);
    assert.deepEqual(await runAsk(ui.host, optionQuestions), { status: 'busy' });
    ui.close();
    assert.deepEqual(await pending, cancelled);
  });
}

test('A14/A15 preserves Unicode editing and focus across real height and width changes', async () => {
  const ui = session({ columns: 40, rows: 12 });
  const pending = runAsk(ui.host, textQuestions);
  await ui.ready;
  assert.ok(ui.frame().length <= 6);
  ui.key(enter);
  ui.key(paste('1?n[]中文👨‍👩‍👧‍👦\r\ne\u0301'));
  assert.match(ui.frame().join('\n'), /é(?:\u001B_pi:c\u0007)?▏/u);
  ui.focus(false);
  ui.key('X');
  ui.key(escape);
  ui.focus(true);
  ui.terminal.rows = 8;
  assert.deepEqual(ui.frame(), ['Resize · Esc back/cancel']);
  ui.key(paste('狭窄窗口忽略'));
  ui.key('\x1b[13;5u');
  for (const width of [0, 1, 2, 20]) {
    assert.ok(ui.frame(width).every(line => line.length <= width));
  }
  ui.terminal.rows = 12;
  assert.equal(ui.host.viewportTooSmall, false);
  assert.match(ui.frame().join('\n'), /é(?:\u001B_pi:c\u0007)?▏/u);
  ui.key('\x7f');
  ui.key('\x1b[13;5u');
  assert.equal(ui.requested, false, '保存不提交');
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers.text, { text: '1?n[]中文👨‍👩‍👧‍👦\n' });
});

test('A16/ui-input flips reading pages without activation and first Enter/Space only reveals offscreen focus', async () => {
  const description = Array.from({ length: 8 }, (_, index) => `Description line ${index + 1}`).join('\n');
  const questions = [{ ...optionQuestions[0], options: [{ label: 'SQLite', description }, { label: 'PostgreSQL' }] }];
  const ui = session({ columns: 40, rows: 12 });
  const pending = runAsk(ui.host, questions);
  await ui.ready;
  assert.match(ui.frame().join('\n'), /> \( \).*SQLite/);
  let renders = ui.renders;
  ui.key('\x1b[6~');
  assert.equal(ui.renders, renders, 'PageDown 不应被组件占用');
  ui.key(']');
  assert.equal(ui.renders, ++renders);
  assert.match(ui.frame().join('\n'), /Description line [12]/);
  ui.key(enter);
  assert.equal(ui.renders, ++renders);
  assert.equal(ui.requested, false);
  assert.match(ui.frame().join('\n'), /> \( \).*SQLite/);
  ui.key(']');
  ui.frame();
  ui.key(' ');
  assert.match(ui.frame().join('\n'), /> \( \).*SQLite/);
  ui.key(' ');
  assert.match(ui.frame().join('\n'), /> \(x\).*SQLite/);
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers.db, { selected: ['SQLite'] });
});

test('A05/A16 selects, edits Other and notes, navigates Review, and submits the revised answers by keyboard', async () => {
  const questions = [{ ...optionQuestions[0], type: 'multi' }, ...textQuestions];
  const ui = session({ columns: 120, rows: 40 });
  const pending = runAsk(ui.host, questions);
  await ui.ready;
  ui.key('1');
  ui.key('n');
  ui.key(paste('Enable WAL'));
  assert.match(ui.frame().join('\n'), /Note.*SQLite/);
  ui.key(enter);
  ui.key('3');
  ui.key(paste('兼容现有配置'));
  ui.key(enter);
  ui.key(enter);
  ui.key(enter);
  ui.key('a');
  ui.key(enter);
  ui.key('b');
  ui.key('\x1b[Z');
  assert.match(ui.frame().join('\n'), /> Done/);
  ui.key(enter);
  ui.key(enter);
  const review = ui.frame().join('\n');
  assert.match(review, /Review/);
  assert.match(review, /Note.*SQLite.*Enable WAL/);
  assert.match(review, /Other: 兼容现有配置/);
  ui.key(enter); // 回到第一题，而不是提交。
  assert.equal(ui.requested, false);
  ui.key('2'); // 多选追加 PostgreSQL。
  ui.key(enter); // 确认修改后立即回到 Review 原题。
  const editedReview = ui.frame().join('\n');
  assert.match(editedReview, /Review/);
  assert.match(editedReview, /PostgreSQL/);
  assert.equal(ui.requested, false);
  ui.key('\t'); // 一步聚焦 Submit。
  assert.match(ui.frame().join('\n'), /> Submit/);
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers, {
    db: { selected: ['SQLite', 'PostgreSQL'], notes: [{ option: 'SQLite', text: 'Enable WAL' }], other: '兼容现有配置' },
    text: { text: 'a\nb' },
  });
});

test('A06/A16 keeps paste as data and lets Discuss discard without changing a previous selection', async () => {
  const ui = session({ matches: (input, binding) => input === 'J' && binding === 'tui.select.down' });
  const pending = runAsk(ui.host, optionQuestions);
  await ui.ready;
  ui.key(paste('2?n]'));
  assert.match(ui.frame().join('\n'), /> \( \).*SQLite/);
  ui.key('J');
  assert.match(ui.frame().join('\n'), /> \( \).*PostgreSQL/);
  ui.key(' ');
  ui.key('?');
  ui.key(paste('J2?n[]'));
  ui.key('\x1b[13;5u');
  assert.match(ui.frame().join('\n'), /J2\?n\[\]/);
  assert.match(ui.frame().join('\n'), /> Send Discuss/);
  ui.key(escape);
  assert.match(ui.frame().join('\n'), /> \(x\).*PostgreSQL/);
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers.db, { selected: ['PostgreSQL'] });
});

test('A08 rejects an unsafe paste as one input and does not send its embedded command', async () => {
  const ui = session();
  const pending = runAsk(ui.host, textQuestions);
  await ui.ready;
  ui.key(enter);
  ui.key('safe');
  ui.key(paste('drop\x1b[13;5u\x1b]52;c;Zm9v\x07'));
  assert.match(ui.frame().join('\n'), /Error: .+/);
  assert.doesNotMatch(ui.frame().join('\n'), /drop|Zm9v/);
  ui.key('\x1b[13;5u');
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers.text, { text: 'safe' });
});

test('A15/A16 handles Kitty keys and rejects unsafe associated text atomically', async () => {
  const ui = session();
  const pending = runAsk(ui.host, textQuestions);
  await ui.ready;
  ui.key('\x1b[13;1:3u'); // 键松开不能打开编辑器。
  assert.match(ui.frame().join('\n'), /> Enter answer/);
  ui.key('\x1b[13u');
  ui.key('字👨‍👩‍👧‍👦e\u0301');
  ui.key('\x1b[1;1:2D'); // 重复事件仍能移动光标。
  ui.key('\x1b[3~');
  ui.key('\x1b[H');
  ui.key('前');
  ui.key('\x1b[65;1;65:27:66u'); // 一个关联文本块不能吞掉控制字符后继续插入。
  ui.key('\x1b[F');
  ui.key('\x1b[47:63;2u');
  ui.key('\x1b[27;5;13~');
  assert.equal(ui.requested, false);
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers.text, { text: '前字👨‍👩‍👧‍👦?' });
});

test('U02/U08 选项备注显示为非焦点 Note 行，n 提示随选择与备注动态变化', async () => {
  const questions = [{ ...optionQuestions[0], type: 'multi' }];
  const ui = session({ columns: 120, rows: 40 });
  const pending = runAsk(ui.host, questions);
  await ui.ready;
  let frame = ui.frame().join('\n');
  assert.doesNotMatch(frame, /Go to/);
  assert.match(frame, /Enter submit/);
  assert.match(frame, /Space toggle/);
  assert.doesNotMatch(frame, /n (?:add|edit) note/);
  ui.key(' ');
  frame = ui.frame().join('\n');
  assert.match(frame, /> \[x\].*SQLite/);
  assert.match(frame, /n add note/);
  ui.key('n');
  ui.key(paste('Enable WAL'));
  ui.key(enter);
  frame = ui.frame().join('\n');
  assert.match(frame, /Note: Enable WAL/);
  assert.doesNotMatch(frame, /> Note:/);
  assert.match(frame, /Enter submit/);
  assert.match(frame, /Shift\+Tab answer/);
  ui.key('\t');
  frame = ui.frame().join('\n');
  assert.match(frame, /> \[x\].*SQLite/);
  assert.match(frame, /n edit note/);
  ui.key('n');
  assert.match(ui.frame().join('\n'), /Enable WAL/);
  ui.key(escape);
  assert.match(ui.frame().join('\n'), /> \[x\].*SQLite/);
  assert.equal(ui.requested, false);
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers.db, {
    selected: ['SQLite'], notes: [{ option: 'SQLite', text: 'Enable WAL' }],
  });
});

test('U02 多题每题只有一个主操作，Review 修改时主操作为 Review，且无 Go to', async () => {
  const questions = [
    { ...optionQuestions[0] },
    { ...optionQuestions[0], id: 'cache', question: 'Which cache?' },
  ];
  const ui = session({ columns: 40, rows: 24 });
  const pending = runAsk(ui.host, questions);
  await ui.ready;
  assert.ok(!ui.frame().join('\n').includes('Go to'));
  assert.ok(ui.frame().some((line) => line.trim() === 'Next'));
  ui.key(enter);
  assert.ok(ui.frame().some((line) => line.trim() === 'Review'));
  assert.ok(!ui.frame().some((line) => line.trim() === 'Next'));
  ui.key(enter);
  assert.ok(ui.frame().some((line) => line.trim() === 'Submit answers'));
  ui.key(enter);
  assert.equal(ui.requested, false);
  assert.ok(ui.frame().some((line) => line.trim() === 'Review'));
  assert.ok(ui.frame().some((line) => line.trim() === 'Next') === false);
  ui.key('\t');
  assert.ok(ui.frame().some((line) => line.includes('> Review')));
  ui.key(enter);
  assert.equal(ui.requested, false);
  ui.key('\t');
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers, {
    db: { selected: ['SQLite'] }, cache: { selected: ['SQLite'] },
  });
});

test('U08/U14 翻页后焦点不可见时 n 首次只揭示焦点，第二次才打开备注编辑', async () => {
  const description = Array.from({ length: 10 }, (_, index) => `Line ${index + 1}`).join('\n');
  const questions = [{
    ...optionQuestions[0], type: 'multi',
    options: [{ label: 'SQLite', description }, { label: 'PostgreSQL' }],
  }];
  const ui = session({ columns: 40, rows: 12 });
  const pending = runAsk(ui.host, questions);
  await ui.ready;
  ui.key(' ');
  ui.key(']');
  assert.doesNotMatch(ui.frame().join('\n'), /> \[x\].*SQLite/);
  const renders = ui.renders;
  ui.key('n');
  assert.equal(ui.renders, renders + 1, '首次 n 只滚动揭示焦点');
  assert.match(ui.frame().join('\n'), /> \[x\].*SQLite/);
  assert.doesNotMatch(ui.frame().join('\n'), /Note · SQLite/);
  ui.key('n');
  assert.match(ui.frame().join('\n'), /Note · SQLite/);
  ui.key(escape);
  assert.match(ui.frame().join('\n'), /> \[x\].*SQLite/);
  ui.key(escape);
  ui.close();
  assert.deepEqual(await pending, cancelled);
});

test('U02/U09 Remove Other 仅在存在时可聚焦，移除后保留其余选择', async () => {
  const questions = [{ ...optionQuestions[0], type: 'multi' }];
  const ui = session({ columns: 120, rows: 40 });
  const pending = runAsk(ui.host, questions);
  await ui.ready;
  assert.doesNotMatch(ui.frame().join('\n'), /Remove Other/);
  ui.key('1'); // 选中 SQLite。
  ui.key('3'); // 打开 Other 编辑。
  ui.key(paste('自定义'));
  ui.key(enter);
  assert.match(ui.frame().join('\n'), /Remove Other/);
  ui.key('\t'); // 主操作 → Remove Other。
  assert.match(ui.frame().join('\n'), /> Remove Other/);
  ui.key(enter);
  const frame = ui.frame().join('\n');
  assert.doesNotMatch(frame, /Remove Other/);
  assert.match(frame, /> \[ \] 3\. Other \(custom\)/);
  ui.key('\t');
  assert.match(ui.frame().join('\n'), /> Submit/);
  ui.key(enter);
  ui.close();
  assert.deepEqual(resultJson(await pending).answers.db, { selected: ['SQLite'] });
});

test('A09/A12 host-driven dispose never calls done, and stale input cannot act on the next surface owner', async () => {
  const ui = session();
  const pending = runAsk(ui.host, textQuestions);
  await ui.ready;
  ui.key(enter);
  ui.key('secret draft');
  ui.remove();
  ui.remove();
  assert.deepEqual(await pending, cancelled);
  assert.equal(ui.requested, false);
  assert.deepEqual(ui.frame(), []);
  const replacement = session({ surface: ui.surface });
  const next = runAsk(replacement.host, optionQuestions);
  await replacement.ready;
  ui.key(enter);
  ui.remove();
  ui.reject();
  assert.equal(replacement.requested, false);
  replacement.key('\x1b[B');
  replacement.key(enter);
  replacement.close();
  assert.deepEqual(resultJson(await next).answers.db, { selected: ['PostgreSQL'] });
});

test('A09 pending Abort closes before install and does not get converted to a viewport refusal', async () => {
  const abort = new AbortController();
  const reason = new Error('stop');
  const ui = session({ columns: 20, rows: 8, custom: () => abort.abort(reason) });
  const pending = runAsk(ui.host, optionQuestions, abort.signal);
  await ui.ready;
  assert.equal(ui.host.viewportTooSmall, false);
  assert.equal(ui.mounted, false);
  assert.equal(ui.requested, true);
  ui.close();
  await assert.rejects(pending, error => error === reason);
});

test('A12 render/read errors close through the host, while a failed close quarantines the surface', async () => {
  const ui = session({ done: () => { throw new Error('private close error'); } });
  const pending = runAsk(ui.host, optionQuestions);
  await ui.ready;
  Object.defineProperty(ui.terminal, 'rows', { get() { throw new Error('private sizing error'); } });
  assert.deepEqual(ui.frame(), []);
  assert.deepEqual(await pending, hostError);
  assert.deepEqual(await runAsk(ui.host, optionQuestions), { status: 'unavailable', code: 'surface_unavailable' });
  assert.equal(ui.opens, 1);
  ui.reject();
});

test('A12 handled input errors cannot become success, and normal custom resolution releases the surface', async () => {
  const ui = session({ requestRender: () => { throw new Error('private input error'); } });
  const pending = runAsk(ui.host, optionQuestions);
  await ui.ready;
  ui.key('\x1b[B');
  assert.equal(ui.requested, true);
  assert.deepEqual(await runAsk(ui.host, optionQuestions), { status: 'busy' });
  ui.close();
  assert.deepEqual(await pending, { status: 'failed', code: 'ui_error' });
  assert.deepEqual(ui.frame(), []);
});

test('A12 视图销毁异常不阻断关闭确认、交互结算和后续问答', async () => {
  const original = AskView.prototype.dispose;
  try {
    const ui = session();
    const pending = runAsk(ui.host, optionQuestions);
    await ui.ready;
    AskView.prototype.dispose = () => { throw new Error('private dispose error'); };
    ui.key('\x1b[B');
    ui.key(enter);
    ui.close();
    assert.equal(ui.requested, true);
    assert.deepEqual(resultJson(await pending).answers.db, { selected: ['PostgreSQL'] });

    const second = session({ surface: ui.surface });
    const secondPending = runAsk(second.host, textQuestions);
    await second.ready;
    ui.key(enter);
    ui.remove();
    ui.reject();
    assert.equal(second.requested, false);
    second.key(enter);
    second.key(paste('next answer'));
    second.key('\x1b[13;5u');
    second.key(enter);
    second.close();
    assert.deepEqual(resultJson(await secondPending).answers.text, { text: 'next answer' });
  } finally {
    AskView.prototype.dispose = original;
  }
});
