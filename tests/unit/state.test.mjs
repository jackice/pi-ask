import assert from 'node:assert/strict';
import test from 'node:test';
import { createAskState, reduceAsk } from '../../src/state.ts';
import { validateAskParams } from '../../src/schema.ts';

const choice = (id, type = 'single') => ({
  id, question: `${id}？`, type,
  options: [{ label: '普通' }, { label: 'Other' }, { label: '日志' }], recommended: [1],
});
const free = (id) => ({ id, question: `${id}？`, type: 'text' });
function start(...inputs) {
  const parsed = validateAskParams({ questions: inputs });
  assert.equal(parsed.ok, true);
  return createAskState(parsed.questions);
}
const enter = { type: 'enter' };
const cancel = { type: 'cancel' };
const toggle = { type: 'toggle' };
const note = { type: 'note' };
const discuss = { type: 'discuss' };
const save = { type: 'saveEdit' };
const tab = (reverse = false) => ({ type: 'tab', reverse });
const move = (direction) => ({ type: 'move', direction });
const select = (index) => ({ type: 'select', index });
const insert = (text) => ({ type: 'insert', text });
const del = (direction) => ({ type: 'delete', direction });

function step(state, ...actions) {
  for (const action of actions) {
    const changed = reduceAsk(state, action);
    assert.equal(changed.effect, undefined, `动作不应结束问答：${action.type}`);
    state = changed.state;
  }
  return state;
}
function submitted(state) {
  const { effect } = reduceAsk(state, enter);
  assert.equal(effect?.status, 'submitted');
  return JSON.parse(effect.result.content[0].text).answers;
}

// 只通过 Tab 到达组目标（主操作、Remove Other、Review Submit）。
function focus(state, kind, index) {
  for (let i = 0; i < 40; i++) {
    if (state.focus.kind === kind && (!('index' in state.focus) || state.focus.index === index)) return state;
    state = step(state, tab());
  }
  assert.fail(`Tab 未到达 ${kind}:${index}`);
}

// 用 Tab 进入答案组后以 ↑↓ 移动，模拟真实键盘聚焦。
function answer(state, kind, index) {
  for (let i = 0; i < 3 && state.focus.kind !== 'option' && state.focus.kind !== 'other'; i++) {
    state = step(state, tab());
  }
  assert.ok(state.focus.kind === 'option' || state.focus.kind === 'other', `无法进入答案组：${state.focus.kind}`);
  const options = state.questions[state.activeQuestion].options.length;
  const target = kind === 'other' ? options : index;
  for (let i = 0; i < 20; i++) {
    const current = state.focus.kind === 'other' ? options : state.focus.index;
    if (current === target) return state;
    state = step(state, move(current < target ? 'down' : 'up'));
  }
  assert.fail(`↑↓ 未到达 ${kind}:${index}`);
}

// 在 Review 中用 ↑↓ 移动题干焦点。
function reviewAt(state, index) {
  assert.equal(state.activeQuestion, 'review');
  for (let i = 0; i < 20; i++) {
    if (state.focus.kind === 'reviewQuestion' && state.focus.index === index) return state;
    const current = state.focus.kind === 'reviewQuestion' ? state.focus.index : state.questions.length;
    state = step(state, move(current < index ? 'down' : 'up'));
  }
  assert.fail(`Review 未到达题干 ${index}`);
}

test('A01 单题推荐不预选，数字选择、Space 切换，普通选项 Enter 显式确认', () => {
  const initial = start(choice('one'));
  assert.deepEqual(initial.answers[0].selected, []);
  assert.deepEqual(initial.focus, { kind: 'option', index: 1 });
  const moved = step(initial, move('up'));
  assert.equal(moved.contentRevision, initial.contentRevision);
  assert.equal(moved.revision, initial.revision + 1);
  assert.equal(step(moved, move('up')), moved);
  for (const index of [-1, 4, NaN, Infinity, 0.5]) assert.equal(step(moved, select(index)), moved);
  const checked = step(moved, select(2));
  assert.deepEqual(checked.answers[0].selected, [2]);
  assert.ok(checked.contentRevision > moved.contentRevision);
  assert.equal(step(checked, select(2)), checked);
  assert.deepEqual(step(checked, toggle).answers[0].selected, []);
  assert.deepEqual(initial.answers[0].selected, []);
  assert.deepEqual(submitted(moved), { one: { selected: ['普通'] } });
  assert.deepEqual(submitted(focus(checked, 'submit')), { one: { selected: ['日志'] } });
});

test('A02/A05 多选 Enter 不改集合，Other 独立编辑及移除，取消勾选删除对应备注', () => {
  let state = start(choice('multi', 'multi'));
  state = step(state, enter);
  assert.equal(state.error.code, 'required');
  assert.equal(step(state, enter), state);
  state = step(state, select(2), note, insert('旧备注'), enter);
  assert.equal(state.focus.kind, 'submit');
  state = step(state, select(0), select(3), insert('自定义'), enter);
  assert.equal(state.focus.kind, 'submit');
  state = step(answer(state, 'other'), toggle, insert('不保存'), cancel);
  assert.equal(state.focus.kind, 'other');
  assert.equal(state.answers[0].other, '自定义');
  assert.deepEqual(submitted(answer(state, 'option', 1)), {
    multi: { selected: ['普通', '日志'], other: '自定义', notes: [{ option: '日志', text: '旧备注' }] },
  });
  state = step(focus(state, 'removeOther'), enter, select(2));
  assert.equal(step(state, select(2)), state);
  state = step(state, toggle, toggle);
  assert.deepEqual(submitted(focus(state, 'submit')), { multi: { selected: ['普通', '日志'] } });
});

test('A05 单选 Other 替换选择，移除后未答；空白备注仅清除原备注', () => {
  let state = start(choice('one'));
  state = step(state, toggle, note, insert('记'), enter);
  state = step(answer(state, 'option', 1), note, del('backward'), insert('  '), enter);
  assert.deepEqual(submitted(state), { one: { selected: ['Other'] } });
  state = step(state, select(3), insert('仅自定义'), enter);
  assert.deepEqual(submitted(state), { one: { other: '仅自定义' } });
  state = step(focus(state, 'removeOther'), enter);
  const rejected = step(focus(state, 'submit'), enter);
  assert.equal(rejected.error.code, 'required');
  assert.deepEqual(rejected.answers[0].selected, []);
  assert.equal(rejected.answers[0].other, undefined);
});

test('A03/A04 左右与 Tab 导航保留草稿，Review 显式提交并定位首个未答题', () => {
  const initial = start(choice('one'), choice('two', 'multi'), free('three'));
  let state = step(initial, select(0), move('right'), move('right'), move('right'));
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 1 });
  state = step(focus(state, 'submit'), enter);
  assert.equal(state.activeQuestion, 1);
  assert.equal(state.error.code, 'required');
  assert.equal(state.error.question, 1);
  assert.deepEqual(state.answers[0].selected, [0]);
  assert.equal(state.returnToReview, true);
  state = step(state, select(2), enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 1 });
  assert.equal(state.returnToReview, undefined);
  state = step(state, move('down'), enter);
  assert.equal(state.activeQuestion, 2);
  assert.equal(state.returnToReview, true);
  state = step(state, enter, insert('原文'), tab(), enter);
  assert.equal(state.focus.kind, 'next');
  state = step(state, enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 2 });
  assert.equal(state.returnToReview, undefined);
  state = step(state, move('left'));
  assert.equal(state.activeQuestion, 2);
  state = step(state, move('right'));
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 0 });
  state = step(state, enter);
  assert.equal(state.activeQuestion, 0);
  assert.equal(state.returnToReview, true);
  state = step(state, select(2), enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 0 });
  assert.equal(state.returnToReview, undefined);
  assert.deepEqual(submitted(focus(state, 'submit')), {
    one: { selected: ['日志'] }, two: { selected: ['日志'] }, three: { text: '原文' },
  });
  const reverse = step(initial, tab(true));
  assert.equal(reverse.focus.kind, 'next');
  assert.equal(step(reverse, tab()).focus.kind, 'option');
  const third = step(initial, move('right'), move('right'));
  assert.equal(third.activeQuestion, 2);
});

test('A03 重访已答单选题后直接确认，不用推荐项覆盖答案', () => {
  const visit = step(start(choice('one'), choice('two')), select(2), move('right'), move('left'));
  const confirmed = step(visit, enter, enter);
  assert.equal(confirmed.activeQuestion, 'review');
  assert.deepEqual(confirmed.focus, { kind: 'reviewQuestion', index: 0 });
  assert.deepEqual(submitted(focus(confirmed, 'submit')).one, { selected: ['日志'] });
  const revisited = step(confirmed, enter);
  assert.equal(revisited.activeQuestion, 0);
  assert.equal(revisited.returnToReview, true);
  assert.deepEqual(revisited.focus, { kind: 'option', index: 2 });
  const returned = step(revisited, enter);
  assert.equal(returned.activeQuestion, 'review');
  assert.equal(returned.returnToReview, undefined);
  assert.deepEqual(returned.answers, confirmed.answers);
  assert.deepEqual(submitted(focus(returned, 'submit')).one, { selected: ['日志'] });
  const other = step(start(choice('one'), choice('two')), select(3), insert('自定义'), save, move('right'), move('left'));
  assert.equal(step(other, enter).editing.text, '自定义');
});

test('A06 Discuss 保存与发送分离；从 Review 返回原焦点且不污染答案', () => {
  const origin = step(start(choice('one'), free('two')), select(2), move('right'), move('right'));
  assert.equal(origin.activeQuestion, 'review');
  assert.deepEqual(origin.focus, { kind: 'reviewQuestion', index: 1 });
  let state = step(origin, discuss, insert('中文\r\n123?n'), save);
  assert.equal(state.focus.kind, 'sendDiscuss');
  assert.equal(step(state, move('left')), state);
  assert.deepEqual(reduceAsk(state, enter).effect, { status: 'discuss', text: '中文\n123?n' });
  state = step(state, cancel);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, origin.focus);
  assert.equal(state.answers, origin.answers);
  state = step(state, discuss, insert(' \n '), save);
  assert.equal(state.error.code, 'empty_text');
  state = step(state, cancel);
  assert.deepEqual(state.focus, origin.focus);
  assert.deepEqual(reduceAsk(state, cancel).effect, { status: 'cancelled' });
});

test('A06 从发送讨论重新编辑后 Esc 放弃讨论，恢复原答题焦点', () => {
  const origin = step(start(choice('one')), select(2));
  const saved = step(origin, discuss, insert('讨论'), save);
  const restored = step(saved, discuss, insert('不发送'), cancel);
  assert.equal(restored.discussion, undefined);
  assert.deepEqual(restored.focus, origin.focus);
  assert.deepEqual(submitted(restored), { one: { selected: ['日志'] } });
});

test('A07 Other、备注及 Discuss 按 UTF-8 字节拒绝超限粘贴，保留上限原文', () => {
  const initial = start(choice('one'));
  const cases = [
    [step(initial, select(3)), 2048, (saved) => saved.answers[0].other],
    [step(initial, toggle, note), 512, (saved) => saved.answers[0].notes[0].text],
    [step(initial, discuss), 2048, (saved) => reduceAsk(saved, enter).effect.text],
  ];
  for (const [editing, limit, getText] of cases) {
    const text = '中'.repeat(Math.floor(limit / 3)) + 'x'.repeat(limit % 3);
    const full = step(editing, insert(text));
    const oversized = step(full, insert('x'));
    assert.equal(oversized.error.code, 'field_too_large');
    assert.equal(oversized.editing, full.editing);
    assert.equal(getText(step(oversized, save)), text);
  }
});

test('A08/A15/A16 编辑按 grapheme 和行移动，粘贴仅为文本并原子拒绝非法输入', () => {
  const family = '👨‍👩‍👧‍👦';
  let state = step(start(free('words')), enter, insert(`a${family}e\u0301\r\n中✌️`));
  assert.equal(state.editing.text, `a${family}e\u0301\n中✌️`);
  assert.equal(state.editing.cursor, 6);
  const original = state;
  state = step(state, { type: 'home' }, move('up'), { type: 'end' });
  assert.equal(state.editing.cursor, 3);
  assert.equal(state.contentRevision, original.contentRevision);
  state = step(state, del('backward'), move('left'), del('forward'));
  assert.equal(state.editing.text, 'a\n中✌️');
  for (const invalid of ['abc\x1b]52;c;x\x07', '\x00', '\u009b', '\ud800', '\u202e', '\u2067', '\t', '\r', '\r\r\n']) {
    const before = state.editing;
    state = step(state, insert(invalid));
    assert.equal(state.error?.code, 'unsafe_text', JSON.stringify(invalid));
    assert.equal(state.editing, before);
    assert.equal(step(state, insert(invalid)), state);
  }
  const before = state.editing;
  state = step(state, insert('中'.repeat(683)));
  assert.equal(state.error.code, 'field_too_large');
  assert.equal(state.editing, before);
  state = step(state, enter, insert('12?n'), tab(), enter);
  assert.equal(state.focus.kind, 'submit');
  assert.deepEqual(submitted(state), { words: { text: 'a\n12?n\n中✌️' } });
});

test('A15 拼接后重新计算 grapheme，组合符和 ZWJ 不能留下半个字符的光标', () => {
  let state = step(start(free('unicode')), enter, insert('a👨👩'), move('left'), insert('\u200d'));
  assert.equal(state.editing.cursor, 2);
  state = step(state, del('backward'), insert('\u0301'));
  assert.equal(state.editing.cursor, 1);
  assert.equal(state.editing.text, 'a\u0301');
  state = step(state, save);
  assert.deepEqual(submitted(state), { unicode: { text: 'a\u0301' } });
});

test('A07 超出结果 JSON 32 KiB 时完整保留编辑缓冲和光标，缩短到恰好上限后可确认', () => {
  const texts = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`q${index}`, { text: index < 7 ? '"'.repeat(2048) : '' }]));
  const room = 32768 - Buffer.byteLength(JSON.stringify({ status: 'submitted', answers: texts })) - Buffer.byteLength('中');
  texts.q7.text = '中' + '"'.repeat(Math.floor(room / 2)) + 'x'.repeat(room % 2);
  let state = start(...Object.keys(texts).map(free));
  for (let i = 0; i < 7; i++) state = step(state, enter, insert(texts[`q${i}`].text), save, enter);
  state = step(state, enter, insert(texts.q7.text + 'x'), move('left'), tab());
  const { answers, editing, contentRevision } = state;
  let rejected = step(state, enter);
  assert.equal(rejected.error.code, 'result_too_large');
  assert.equal(rejected.error.question, 7);
  assert.equal(rejected.focus.kind, 'done');
  assert.equal(rejected.editing, editing);
  assert.equal(rejected.answers, answers);
  assert.equal(rejected.contentRevision, contentRevision);
  assert.equal(step(rejected, enter), rejected);
  rejected = step(rejected, tab(), del('forward'), save, enter);
  const review = focus(rejected, 'submit');
  const { effect } = reduceAsk(review, enter);
  assert.equal(effect?.status, 'submitted');
  assert.equal(Buffer.byteLength(effect.result.content[0].text), 32768);
  assert.deepEqual(JSON.parse(effect.result.content[0].text).answers, texts);
});

test('A07 候选选项超预算不改选择，删减旧草稿后同一选项可选', () => {
  const texts = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`q${i}`, { text: '"'.repeat(2048) }]));
  const options = [{ label: '短' }, { label: '长'.repeat(50) }];
  const tail = { id: 'pick', type: 'multi', question: '尾题？', options };
  // 前七题已占大半预算；最后一题用 Other 和备注逼近同一 JSON 上限。
  const saved = { selected: ['短'], other: '"'.repeat(1800), notes: [{ option: '短', text: '' }] };
  const payload = { status: 'submitted', answers: { ...texts, pick: saved } };
  const room = 32768 - Buffer.byteLength(JSON.stringify(payload));
  saved.notes[0].text = '"'.repeat(Math.floor(room / 2));
  let state = start(...Object.keys(texts).map(free), tail);
  for (const { text } of Object.values(texts)) state = step(state, enter, insert(text), save, enter);
  state = step(state, select(0), select(2), insert(saved.other), enter);
  state = step(answer(state, 'option', 0), note, insert(saved.notes[0].text), enter);
  const answers = state.answers;
  state = step(state, select(1));
  assert.equal(state.error.code, 'result_too_large');
  assert.deepEqual(state.focus, { kind: 'option', index: 1 });
  assert.equal(state.answers, answers);
  state = step(focus(state, 'removeOther'), enter, select(1));
  assert.ok(state.answers[7].selected.includes(1));
  assert.equal(state.error, undefined);
});

test('U01 精简焦点组：Tab 直达主操作，组环含 Remove Other，Tab 不执行动作', () => {
  const single = start(choice('one'));
  assert.deepEqual(single.focus, { kind: 'option', index: 1 });
  const toSubmit = step(single, tab());
  assert.equal(toSubmit.focus.kind, 'submit');
  assert.equal(toSubmit.contentRevision, single.contentRevision);
  assert.equal(toSubmit.revision, single.revision + 1);
  assert.deepEqual(step(toSubmit, tab(true)).focus, single.focus);
  assert.deepEqual(step(single, tab(true)).focus, { kind: 'submit' });
  assert.deepEqual(single.answers[0], { selected: [] });

  const multi = start(choice('one'), choice('two', 'multi'));
  const primary = step(multi, tab());
  assert.equal(primary.focus.kind, 'next');
  assert.equal(primary.contentRevision, multi.contentRevision);
  assert.equal(step(primary, tab(true)).focus.kind, multi.focus.kind);
  assert.equal(step(answer(multi, 'other'), tab()).focus.kind, 'next');

  const withOther = step(multi, select(3), insert('x'), enter);
  assert.equal(withOther.focus.kind, 'next');
  const removed = step(withOther, tab());
  assert.equal(removed.focus.kind, 'removeOther');
  const backToAnswer = step(removed, tab());
  assert.equal(backToAnswer.focus.kind, 'other');
  assert.equal(step(backToAnswer, tab()).focus.kind, 'next');
  assert.equal(step(backToAnswer, tab(true)).focus.kind, 'removeOther');
  assert.equal(step(removed, tab(true)).focus.kind, 'next');

  const text = start(free('one'), choice('two'));
  assert.equal(text.focus.kind, 'text');
  const textPrimary = step(text, tab());
  assert.equal(textPrimary.focus.kind, 'next');
  assert.equal(step(textPrimary, tab(true)).focus.kind, 'text');
});

test('U01/U05 Review 初始聚焦首个未答题，Tab 一步到 Submit，↑↓ 在题干与 Submit 间移动', () => {
  const initial = start(choice('a'), choice('b'), choice('c'));
  let state = step(initial, select(0), move('right'), move('right'), move('right'));
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 1 });
  const submit = step(state, tab());
  assert.equal(submit.focus.kind, 'submit');
  assert.deepEqual(step(submit, tab(true)).focus, { kind: 'reviewQuestion', index: 1 });
  const last = reviewAt(state, 2);
  assert.equal(step(last, move('down')).focus.kind, 'submit');
  assert.deepEqual(step(step(last, move('down')), move('up')).focus, { kind: 'reviewQuestion', index: 2 });
  const left = step(last, move('left'));
  assert.equal(left.activeQuestion, 2);
  assert.equal(left.returnToReview, undefined);
  assert.equal(left.focus.kind, 'option');
  assert.equal(step(state, move('right')), state);
});

test('U01/U05 Review 缺答逐个定位且修改确认回到原题，只有全答显式提交才产生结果', () => {
  const initial = start(...['q0', 'q1', 'q2', 'q3', 'q4'].map((id) => choice(id)));
  let state = step(initial, select(0), enter);
  state = step(state, move('right'));
  state = step(state, select(0), enter);
  state = step(state, select(0), enter);
  state = step(state, move('right'));
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 1 });
  let outcome = reduceAsk(step(state, tab()), enter);
  assert.equal(outcome.effect, undefined);
  assert.equal(outcome.state.activeQuestion, 1);
  assert.equal(outcome.state.returnToReview, true);
  assert.equal(outcome.state.error.code, 'required');
  assert.deepEqual(outcome.state.focus, { kind: 'option', index: 1 });
  state = step(outcome.state, select(0), enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 1 });
  assert.equal(state.returnToReview, undefined);
  outcome = reduceAsk(step(state, tab()), enter);
  assert.equal(outcome.effect, undefined);
  assert.equal(outcome.state.activeQuestion, 4);
  assert.equal(outcome.state.returnToReview, true);
  assert.equal(outcome.state.error.code, 'required');
  state = step(outcome.state, select(0), enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 4 });
  state = reviewAt(state, 0);
  const before = state.answers;
  state = step(state, enter);
  assert.equal(state.activeQuestion, 0);
  assert.equal(state.returnToReview, true);
  state = step(state, select(2), enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 0 });
  assert.equal(state.returnToReview, undefined);
  assert.deepEqual(state.answers.slice(1), before.slice(1));
  state = step(state, enter);
  assert.equal(state.returnToReview, true);
  const boundary = step(state, move('left'));
  assert.equal(boundary, state);
  const moved = step(state, move('right'));
  assert.equal(moved.activeQuestion, 1);
  assert.equal(moved.returnToReview, undefined);
  state = step(moved, move('right'), move('right'), move('right'), move('right'));
  assert.equal(state.activeQuestion, 'review');
  const final = reduceAsk(focus(state, 'submit'), enter);
  assert.equal(final.effect?.status, 'submitted');
  assert.deepEqual(JSON.parse(final.effect.result.content[0].text).answers, {
    q0: { selected: ['日志'] }, q1: { selected: ['普通'] }, q2: { selected: ['普通'] },
    q3: { selected: ['普通'] }, q4: { selected: ['普通'] },
  });
});

test('U01 修改模式保持返回标记：编辑取消/保存、Note、Other、Discuss 均不提前离开题目', () => {
  let state = start(choice('a', 'multi'), free('b'));
  state = step(state, select(0), enter);
  state = step(state, enter, insert('text'), tab(), enter);
  assert.equal(state.focus.kind, 'next');
  state = step(state, enter);
  assert.equal(state.activeQuestion, 'review');
  state = step(reviewAt(state, 0), enter);
  assert.equal(state.activeQuestion, 0);
  assert.equal(state.returnToReview, true);
  state = step(state, note, insert('memo'), enter);
  assert.equal(state.focus.kind, 'next');
  assert.equal(state.activeQuestion, 0);
  assert.equal(state.returnToReview, true);
  assert.deepEqual(state.answers[0].notes, [{ option: 0, text: 'memo' }]);
  state = step(state, tab(), note, insert('scratch'), cancel);
  assert.equal(state.focus.kind, 'option');
  assert.equal(state.activeQuestion, 0);
  assert.equal(state.returnToReview, true);
  assert.deepEqual(state.answers[0].notes, [{ option: 0, text: 'memo' }]);
  state = step(state, select(3), insert('custom'), enter);
  assert.equal(state.focus.kind, 'next');
  assert.equal(state.activeQuestion, 0);
  assert.equal(state.returnToReview, true);
  assert.equal(state.answers[0].other, 'custom');
  state = step(state, discuss, insert('讨论'), save);
  assert.equal(state.focus.kind, 'sendDiscuss');
  assert.equal(state.returnToReview, true);
  state = step(state, cancel);
  assert.equal(state.focus.kind, 'next');
  assert.equal(state.activeQuestion, 0);
  assert.equal(state.returnToReview, true);
  state = step(state, enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 0 });
  assert.equal(state.returnToReview, undefined);
  assert.deepEqual(state.answers, [
    { selected: [0], other: 'custom', notes: [{ option: 0, text: 'memo' }] },
    { selected: [], text: 'text' },
  ]);
  state = step(reviewAt(state, 1), enter);
  assert.equal(state.activeQuestion, 1);
  assert.equal(state.returnToReview, true);
  state = step(state, enter, insert('2'), tab(), enter);
  assert.equal(state.focus.kind, 'next');
  assert.equal(state.activeQuestion, 1);
  assert.equal(state.returnToReview, true);
  state = step(state, enter);
  assert.equal(state.activeQuestion, 'review');
  assert.deepEqual(state.focus, { kind: 'reviewQuestion', index: 1 });
  assert.equal(state.returnToReview, undefined);
  assert.deepEqual(submitted(focus(state, 'submit')), {
    a: { selected: ['普通'], other: 'custom', notes: [{ option: '普通', text: 'memo' }] },
    b: { text: 'text2' },
  });
});

test('U02 n 仅对已选普通项生效；数字键进入 Other 编辑；Remove Other 仅在存在时可聚焦', () => {
  let state = start(choice('one'));
  assert.equal(step(state, note), state);
  state = step(state, select(0));
  state = step(state, note);
  assert.equal(state.focus.kind, 'editor');
  assert.equal(state.editing.target.kind, 'note');
  assert.equal(state.editing.target.option, 0);
  state = step(state, insert('memo'), enter);
  assert.deepEqual(state.answers[0].notes, [{ option: 0, text: 'memo' }]);
  state = step(state, select(1), toggle);
  assert.deepEqual(state.answers[0], { selected: [] });
  assert.equal(step(state, note), state);

  const noOther = start(choice('one'), choice('two'));
  const primary = step(noOther, tab());
  assert.equal(primary.focus.kind, 'next');
  assert.equal(step(primary, tab()).focus.kind, 'option');
  assert.equal(step(primary, tab(true)).focus.kind, 'option');

  let withOther = start(choice('one'));
  const editing = step(withOther, select(3));
  assert.equal(editing.focus.kind, 'editor');
  assert.equal(editing.editing.target.kind, 'other');
  withOther = step(editing, insert('custom'), enter);
  assert.equal(withOther.answers[0].other, 'custom');
  assert.equal(withOther.focus.kind, 'submit');
  const cleared = step(withOther, tab(), enter);
  assert.equal(cleared.focus.kind, 'other');
  assert.equal(cleared.answers[0].other, undefined);
  assert.equal(step(cleared, tab()).focus.kind, 'submit');
  assert.equal(step(step(cleared, tab()), tab(true)).focus.kind, 'option');
});

test('A04/A08 确定性随机动作不会越界、隐式提交或污染旧快照', () => {
  let seed = 0x10203040;
  const next = () => seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  const initial = start(choice('a'), choice('b', 'multi'), free('c'));
  let state = initial;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (let i = 0; i < 10_000; i++) {
    const actions = [enter, cancel, toggle, note, discuss, save, tab(), tab(true), move('left'), move('right'), move('up'), move('down'),
      select((next() >>> 16) % 12 - 2), insert(['a', '\n', '1?n', '✌️', '👨‍👩‍👧‍👦', '\u0301', '\x1b'][(next() >>> 16) % 7]),
      del('forward'), del('backward'), { type: 'home' }, { type: 'end' }];
    const action = actions[(next() >>> 16) % actions.length];
    const previous = state;
    const { state: changed, effect } = reduceAsk(state, action);
    if (effect?.status === 'submitted') {
      assert.equal(action.type, 'enter');
      assert.equal(previous.activeQuestion, 'review');
      assert.equal(previous.focus.kind, 'submit');
      assert.deepEqual(Object.keys(JSON.parse(effect.result.content[0].text).answers), ['a', 'b', 'c']);
    } else if (effect?.status === 'discuss') {
      assert.equal(action.type, 'enter');
      assert.equal(previous.focus.kind, 'sendDiscuss');
      assert.ok(effect.text.trim());
    } else if (effect?.status === 'cancelled') {
      assert.equal(action.type, 'cancel');
      assert.equal(previous.editing, undefined);
      assert.notEqual(previous.focus.kind, 'sendDiscuss');
    }
    state = effect ? initial : changed;
    if (changed !== previous) assert.equal(changed.revision, previous.revision + 1);
    if (state.activeQuestion !== 'review') assert.ok(state.activeQuestion >= 0 && state.activeQuestion < 3);
    assert.ok(!['note', 'questionTab', 'reviewTab'].includes(state.focus.kind));
    if (state.focus.kind === 'option') {
      assert.ok(state.focus.index >= 0 && state.focus.index < state.questions[state.activeQuestion].options.length);
    }
    if (state.focus.kind === 'reviewQuestion') {
      assert.ok(state.focus.index >= 0 && state.focus.index < 3);
    }
    if (state.returnToReview !== undefined) {
      assert.equal(state.returnToReview, true);
      assert.ok(state.questions.length > 1);
      assert.notEqual(state.activeQuestion, 'review');
    }
    if (action.type === 'enter' && previous.returnToReview === true
      && (previous.focus.kind === 'next' || previous.focus.kind === 'submit')
      && changed.activeQuestion === 'review') {
      assert.equal(changed.answers, previous.answers);
      assert.equal(effect, undefined);
    }
    if (state.editing) {
      assert.ok(state.editing.cursor >= 0 && state.editing.cursor <= [...segmenter.segment(state.editing.text)].length);
      assert.ok(['editor', 'done'].includes(state.focus.kind));
    }
    for (const [index, answer] of state.answers.entries()) {
      assert.deepEqual(answer.selected, [...new Set(answer.selected)].sort((a, b) => a - b));
      assert.ok(answer.selected.every((option) => option >= 0 && option < state.questions[index].options.length));
      assert.ok((answer.notes ?? []).every(({ option }) => answer.selected.includes(option)));
      if (index === 0) assert.ok(answer.selected.length + Number(answer.other !== undefined) <= 1);
    }
  }
  assert.deepEqual(initial.answers, [{ selected: [] }, { selected: [] }, { selected: [] }]);
});
