import assert from 'node:assert/strict';
import test from 'node:test';
import { renderAskResult } from '../../src/history.ts';
import { encodeSubmitted } from '../../src/result.ts';
import { validateAskParams } from '../../src/schema.ts';

// 固定种子，失败可复现；覆盖控制序列、bidi、孤立代理、深层对象与随机答案。
let seed = 0x5eed1234;
const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);

const HOSTILE = [
  '\x1b]52;c;c2VjcmV0\x07', '\x1b]8;;https://evil.example\x07', '\x1b_APC\x07',
  '\x1b', '\x00', '\x9b', '\u202e', '\u2067', '\u2066', '\ud800', '\udfff',
  '👨‍👩‍👧‍👦', 'e\u0301', '✌️', '\n', '\t', 'a'.repeat(4000), '__proto__', 'constructor',
];
const text = () => HOSTILE[next() % HOSTILE.length];
const maybe = (value) => next() % 3 === 0 ? value : undefined;
const record = () => Object.create(next() % 2 ? null : Object.prototype);

function randomQuestion() {
  const question = record();
  question.id = next() % 5 === 0 ? text() : `q${next() % 10}`;
  question.question = next() % 4 === 0 ? text() : `Question ${next() % 5}`;
  if (next() % 4 === 0) question.type = ['single', 'multi', 'text', 'bad'][next() % 4];
  if (next() % 3 === 0) question.header = text();
  if (next() % 2 === 0) {
    question.options = Array.from({ length: next() % 10 }, () => {
      const option = record();
      option.label = next() % 3 === 0 ? text() : `Option ${next() % 5}`;
      if (next() % 3 === 0) option.description = text();
      if (next() % 7 === 0) option.extra = text();
      return option;
    });
  }
  if (next() % 3 === 0) question.recommended = [next() % 12, next() % 12];
  if (next() % 11 === 0) question.__proto__ = { polluted: true };
  return question;
}

function randomParams() {
  if (next() % 9 === 0) return text();
  if (next() % 9 === 0) return Array.from({ length: next() % 4 }, randomQuestion);
  const params = record();
  params.questions = Array.from({ length: next() % 10 }, randomQuestion);
  if (next() % 5 === 0) params.extra = text();
  return params;
}

const unsafe = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u;

test('A08 10,000 个非法/边界参数不抛出，成功结果不含控制序列或 bidi', () => {
  for (let i = 0; i < 10_000; i++) {
    const params = randomParams();
    const result = validateAskParams(params);
    assert.equal(typeof result.ok, 'boolean');
    if (!result.ok) {
      assert.equal(typeof result.code, 'string');
      assert.equal(typeof result.path, 'string');
      continue;
    }
    const encoded = JSON.stringify(result.questions);
    assert.doesNotMatch(encoded, unsafe, `iteration ${i}`);
    for (const question of result.questions) {
      assert.equal(typeof question.id, 'string');
      assert.doesNotMatch(question.question, unsafe);
      for (const option of question.options ?? []) {
        assert.doesNotMatch(option.label, unsafe);
        if (option.description !== undefined) assert.doesNotMatch(option.description, unsafe);
      }
    }
  }
});

test('A08 深层对象与污染键不会导致异常或默认选择', () => {
  let deep = {};
  for (let i = 0; i < 10_000; i++) deep = { next: deep };
  const result = validateAskParams(deep);
  assert.equal(result.ok, false);
  const polluted = JSON.parse('{"questions":[{"id":"q","question":"safe","__proto__":{"x":1}}]}');
  assert.equal(validateAskParams(polluted).ok, false);
  assert.equal({}.polluted, undefined);
});

test('A08 10,000 份随机答案编码不抛出，输出不含控制序列', () => {
  const parsed = validateAskParams({
    questions: [
      { id: 'choice', question: 'Choice?', type: 'multi', options: [{ label: 'A' }, { label: 'B' }] },
      { id: 'free', question: 'Free?', type: 'text' },
    ],
  });
  assert.equal(parsed.ok, true);
  for (let i = 0; i < 10_000; i++) {
    const drafts = [
      {
        selected: Array.from({ length: next() % 4 }, () => next() % 4 - 1),
        ...(next() % 2 === 0 ? { other: next() % 3 === 0 ? text() : `other ${next() % 4}` } : {}),
        notes: Array.from({ length: next() % 3 }, () => ({ option: next() % 4 - 1, text: text() })),
      },
      { selected: [], ...(next() % 2 === 0 ? { text: next() % 3 === 0 ? text() : `answer ${next() % 4}` } : {}) },
    ];
    const result = encodeSubmitted(parsed.questions, drafts);
    if (result === undefined) continue;
    const content = result.content[0].text;
    assert.doesNotMatch(content.replaceAll('\\n', '').replaceAll('\\t', ''), unsafe);
    assert.doesNotThrow(() => JSON.parse(content));
    assert.equal(result.details.questions.length, 2);
  }
});

const theme = { fg: (_tone, value) => value, bold: (value) => value };

function randomPayload() {
  const payload = record();
  payload.status = ['submitted', 'discuss', 'cancelled', 'busy', 'invalid', 'failed', 'unknown'][next() % 7];
  if (payload.status === 'submitted') {
    payload.answers = record();
    payload.answers[next() % 3 === 0 ? '__proto__' : `q${next() % 3}`] = {
      selected: [text(), `A${next() % 3}`], text: text(), notes: [{ option: text(), text: text() }], other: text(),
    };
  } else {
    payload.text = text();
    payload.code = text();
    payload.path = text();
  }
  return payload;
}

test('A08 1,000 份损坏历史只产生安全文本，不执行控制序列', () => {
  for (let i = 0; i < 1_000; i++) {
    const details = next() % 3 === 0 ? undefined : { version: next() % 3, status: 'submitted', questions: [randomQuestion()] };
    const result = {
      content: [{ type: 'text', text: JSON.stringify(randomPayload()) }],
      details,
      isError: next() % 2 === 0,
    };
    let lines;
    assert.doesNotThrow(() => {
      lines = renderAskResult(result, { expanded: next() % 2 === 0, isPartial: false }, theme, {}).render(40 + next() % 80);
    });
    const output = lines.join('\n');
    assert.doesNotMatch(output.replaceAll('\n', ''), unsafe);
    assert.doesNotMatch(output, /CLASSIFIED|__proto__|constructor/);
  }
});
