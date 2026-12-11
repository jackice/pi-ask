import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAskOutcome, renderAskCall, renderAskResult } from '../../src/history.ts';
import { encodeSubmitted } from '../../src/result.ts';
import { validateAskParams } from '../../src/schema.ts';
import { displayWidth } from '@jackice/pi-ui';

const theme = { fg: (_tone, text) => text, bold: (text) => text };
const args = { questions: [
  { id: 'features', question: 'Which features?', type: 'multi', options: [
    { label: 'Other' }, { label: 'Logs' }, { label: 'Traces' },
  ] },
  { id: 'extra', question: 'Anything else?', type: 'text' },
] };
const checked = validateAskParams(args);
assert.equal(checked.ok, true);

function wire(payload, details, isError) {
  return { content: [{ type: 'text', text: JSON.stringify(payload) }], details, isError };
}

function render(result, { expanded = false, isPartial = false, width = 90, ...context } = {}) {
  return renderAskResult(result, { expanded, isPartial }, theme, context).render(width).join('\n');
}

const submitted = encodeSubmitted(checked.questions, [
  { selected: [0, 1, 2], notes: [{ option: 1, text: 'Keep logs' }], other: 'Custom' },
  { selected: [], text: '兼容旧数据👨‍👩‍👧‍👦' },
]);
const complete = JSON.parse(submitted.content[0].text);

const unreadable = /historical result (?:is )?(?:unreadable|unavailable)/i;

function assertNoAnswers(output) {
  assert.doesNotMatch(output, /✓|Which features\?|Anything else\?|Keep logs|兼容旧数据|CLASSIFIED/);
}

test('A17/ui-frames 不将流式参数或 partial 内容写入 TUI/HTML 正文', () => {
  const privateArgs = { get questions() { assert.fail('Call renderer must not read the args'); } };
  assert.deepEqual(renderAskCall(privateArgs, theme, { argsComplete: false }).render(90), ['Ask']);
  assert.deepEqual(renderAskCall(args, theme, { argsComplete: true }).render(90), ['Ask']);
  const partial = { get content() { assert.fail('Partial renderer must not read content'); } };
  assert.equal(render(partial, { isPartial: true }), '');
});

test('A17/ui-result 无 args 的历史按 details 题序联结内容并保留选项、备注和 Unicode', () => {
  const reordered = wire({ status: 'submitted', answers: { extra: complete.answers.extra, features: complete.answers.features } }, submitted.details);
  const compact = render(reordered);
  const expanded = render(reordered, { expanded: true });
  assert.match(compact, /Which features\?[\s\S]+Anything else\?/);
  assert.match(compact, /\+2 items/);
  assert.doesNotMatch(compact, /Traces|Other: Custom/);
  assert.match(expanded, /Which features\?[\s\S]+Other[\s\S]+Logs[\s\S]+Note · Logs: Keep logs[\s\S]+Traces[\s\S]+Other: Custom[\s\S]+Anything else\?[\s\S]+兼容旧数据👨‍👩‍👧‍👦/);
  assert.equal(expanded, render(reordered, { expanded: true, args }));
});

test('A17/ui-terminal 七种协议终态只编码公开内容和安全原因', () => {
  const cases = [
    [{ status: 'submitted', result: submitted }, complete, false, /Which features\?/],
    [{ status: 'discuss', text: '需要\r\n讨论' }, { status: 'discuss', text: '需要\n讨论' }, false, /Ask · Discuss[\s\S]+需要[\s\S]+讨论/],
    [{ status: 'cancelled' }, { status: 'cancelled' }, false, /Ask · Cancelled/],
    [{ status: 'unavailable', code: 'unsupported_mode' }, { status: 'unavailable', code: 'unsupported_mode' }, false, /Ask · Unavailable[\s\S]+interactive/i],
    [{ status: 'unavailable', code: 'child_agent' }, { status: 'unavailable', code: 'child_agent' }, false, /Ask · Unavailable[\s\S]+child agent/i],
    [{ status: 'unavailable', code: 'surface_unavailable' }, { status: 'unavailable', code: 'surface_unavailable' }, false, /Ask · Unavailable[\s\S]+surface/i],
    [{ status: 'unavailable', code: 'viewport_too_small' }, { status: 'unavailable', code: 'viewport_too_small' }, false, /Ask · Unavailable[\s\S]+too small/i],
    [{ status: 'busy' }, { status: 'busy' }, false, /Ask · Busy/],
    [{ ok: false, code: 'unsafe_text', path: 'questions[0].options[1].label' }, { status: 'invalid', code: 'unsafe_text', path: 'questions[0].options[1].label' }, true, /Ask · Invalid[\s\S]+questions\[0\]\.options\[1\]\.label[\s\S]+unsafe/i],
    [{ status: 'failed', code: 'host_error' }, { status: 'failed', code: 'host_error' }, true, /Ask · Failed[\s\S]+host/i],
    [{ status: 'failed', code: 'ui_error' }, { status: 'failed', code: 'ui_error' }, true, /Ask · Failed[\s\S]+interface/i],
    [{ status: 'failed', code: 'result_error' }, { status: 'failed', code: 'result_error' }, true, /Ask · Failed[\s\S]+result/i],
  ];
  for (const [input, payload, isError, visible] of cases) {
    const encoded = encodeAskOutcome(input);
    assert.deepEqual(encoded, wire(payload, payload.status === 'submitted' ? submitted.details : { version: 1, status: payload.status }, isError));
    const output = render(encoded, { args });
    assert.match(output, visible);
    if (payload.status !== 'submitted') assertNoAnswers(output);
  }
});

test('A08/A17/ui-terminal 损坏或未知 details 不回显问题或伪造确认', () => {
  let getterCalled = false;
  const mismatched = wire({ ...complete, answers: { ...complete.answers, CLASSIFIED: { text: 'value' } } }, submitted.details);
  assert.match(render(mismatched), /Historical result unreadable/);
  assertNoAnswers(render(mismatched));
  const accessor = { version: 1, status: 'submitted', get questions() { getterCalled = true; return submitted.details.questions; } };
  const [first, second] = submitted.details.questions;
  for (const details of [undefined, { ...submitted.details, version: 2 }, { ...submitted.details, status: 'busy' },
    { ...submitted.details, questions: [first] }, { ...submitted.details, questions: [first, first] },
    { ...submitted.details, questions: [{ ...first, question: 'CLASSIFIED\x1b]52;;c2VjcmV0\x07' }, second] },
    { ...submitted.details, extra: 'CLASSIFIED' }, accessor, Object.create(submitted.details),
  ]) {
    const output = render(wire(complete, details), { expanded: true });
    assert.match(output, details === undefined ? /Ask · Submitted/ : /Historical result unreadable/);
    assertNoAnswers(output);
  }
  assert.equal(getterCalled, false);
});

test('A17/ui-terminal 若 args 可用，题序、文本、选项及题型必须匹配', () => {
  for (const questions of [
    [...args.questions].reverse(),
    [{ ...args.questions[0], question: 'CLASSIFIED' }, args.questions[1]],
    [{ ...args.questions[0], options: [...args.questions[0].options].reverse() }, args.questions[1]],
    [{ ...args.questions[0], type: 'single' }, args.questions[1]],
    [{ ...args.questions[0], options: args.questions[0].options.slice(0, 2) }, args.questions[1]],
  ]) assertNoAnswers(render(submitted, { args: { questions }, expanded: true }));
  assertNoAnswers(render(submitted, { isError: true }));
});

test('A07/A08/A17 损坏 payload、未知字段、重复键和越界内容仅显示固定提示', () => {
  const details = submitted.details;
  const invalid = [
    wire({ status: 'submitted', answers: { features: { selected: ['A', ' A '] } } }, details),
    wire({ status: 'submitted', answers: { features: { selected: ['A'], notes: [{ option: 'B', text: 'CLASSIFIED' }] } } }, details),
    wire({ status: 'submitted', answers: { features: { selected: ['A'], text: 'CLASSIFIED' } } }, details),
    wire({ status: 'submitted', answers: { features: { text: 'a'.repeat(2049) } } }, details),
    wire({ status: 'discuss', text: 'CLASSIFIED\u202e' }, { version: 1, status: 'discuss' }),
    wire({ status: 'discuss', text: 'CLASSIFIED\ud800' }, { version: 1, status: 'discuss' }),
    wire({ status: 'cancelled', text: 'CLASSIFIED' }, { version: 1, status: 'cancelled' }),
    wire({ status: 'invalid', code: 'unsafe_text', path: 'questions[0].CLASSIFIED' }, { version: 1, status: 'invalid' }, true),
    wire({ status: 'failed', code: 'CLASSIFIED' }, { version: 1, status: 'failed' }, true),
    ...[
      '{"status":"busy","st\\u0061tus":"cancelled"}',
      '{"status":"submitted","answers":{"__proto__":{"text":"CLASSIFIED"}}}',
      JSON.stringify(complete).padEnd(32769, ' '),
      'CLASSIFIED is not JSON',
    ].map(text => ({ content: [{ type: 'text', text }], details })),
    { ...submitted, content: [...submitted.content, { type: 'text', text: 'CLASSIFIED' }] },
  ];
  for (const result of invalid) {
    const output = render(result, { expanded: true });
    assert.match(output, unreadable);
    assertNoAnswers(output);
  }
});

test('A08 合法内容允许 JSON 空白和需要转义的文本，fallback 也不会输出控制序列', () => {
  const text = '键: "引号"，{括号}，反斜线\\';
  const details = { version: 1, status: 'discuss' };
  const content = [{ type: 'text', text: JSON.stringify({ text, status: 'discuss' }, null, 2) }];
  assert.ok(render({ content, details }).includes(text));
  assert.ok(render({ content: [{ ...content[0], text: '{"status":"discuss","text":"CLASSIFIED\\u001b"}' }] }).match(unreadable));
});

test('E01 outputPad 0/1/2/4 在历史卡片上只应用一次', () => {
  const reordered = wire({ status: 'submitted', answers: { extra: complete.answers.extra, features: complete.answers.features } }, submitted.details);
  for (const pad of [0, 1, 2, 4]) {
    const lines = render(reordered, { outputPad: pad, width: 80 }).split('\n');
    for (const line of lines) assert.equal(displayWidth(line), 80, `pad=${pad}`);
    const border = lines[0].indexOf('╭');
    assert.equal(border, Math.min(pad, 39), `pad=${pad}`);
  }
  const cancelled = render(wire({ status: 'cancelled' }, { version: 1, status: 'cancelled' }), { outputPad: 1, width: 60 }).split('\n');
  assert.equal(cancelled[0].indexOf('Ask'), 4);
  assert.ok(cancelled.every((line) => displayWidth(line) === 60));
});
