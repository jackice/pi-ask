import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAskParams } from '../../src/schema.ts';

const choice = { id: 'db', question: '数据库？', options: [{ label: 'SQLite' }, { label: 'Postgres' }], recommended: [0] };

test('A01 推荐项只作为元数据，默认题型是单选', () => {
  assert.deepEqual(validateAskParams({ questions: [choice] }), {
    ok: true, questions: [{ ...choice, type: 'single' }],
  });
});

test('A07 错误定位到具体字段且不回显值', () => {
  const cases = [
    [{ ...choice, id: 'constructor' }, 'invalid_id', 'questions[0].id'],
    [{ ...choice, options: [{ label: 'a' }, { label: ' a ' }] }, 'duplicate_label', 'questions[0].options[1].label'],
    [{ ...choice, recommended: [2] }, 'invalid_index', 'questions[0].recommended[0]'],
    [{ ...choice, type: 'text' }, 'unexpected_field', 'questions[0].options'],
    [{ ...choice, optional: true }, 'unknown_field', 'questions[0]'],
  ];
  for (const [question, code, path] of cases) {
    assert.deepEqual(validateAskParams({ questions: [question] }), { ok: false, code, path });
  }
  assert.deepEqual(validateAskParams({ questions: [choice, choice] }), {
    ok: false, code: 'duplicate_id', path: 'questions[1].id',
  });
});

test('A07 拒绝非对象外壳、错误字段类型和非法推荐，同时保留合法多选推荐', () => {
  const text = { id: 'reason', question: '原因？', type: 'text' };
  const multi = { ...choice, type: 'multi', header: '配置', recommended: [1, 0] };
  assert.deepEqual(validateAskParams({ questions: [multi] }), { ok: true, questions: [multi] });
  const cases = [
    [null, 'expected_object', 'questions'],
    [{ questions: {} }, 'invalid_count', 'questions'],
    [{ questions: [Object.create(choice)] }, 'expected_object', 'questions[0]'],
    [{ questions: [{ ...choice, type: 'radio' }] }, 'invalid_type', 'questions[0].type'],
    [{ questions: [{ ...text, question: ' \n ' }] }, 'empty_text', 'questions[0].question'],
    [{ questions: [{ ...text, header: 1 }] }, 'expected_text', 'questions[0].header'],
    [{ questions: [{ ...text, recommended: [] }] }, 'unexpected_field', 'questions[0].recommended'],
    [{ questions: [{ ...choice, options: [{ label: 'a' }] }] }, 'invalid_count', 'questions[0].options'],
    [{ questions: [{ ...choice, options: [null, { label: 'b' }] }] }, 'expected_object', 'questions[0].options[0]'],
    [{ questions: [{ ...choice, options: [{ label: 'a', extra: true }, { label: 'b' }] }] },
      'unknown_field', 'questions[0].options[0]'],
    [{ questions: [{ ...choice, options: [{ label: '' }, { label: 'b' }] }] }, 'empty_text', 'questions[0].options[0].label'],
    [{ questions: [{ ...choice, options: [{ label: 'a', description: 1 }, { label: 'b' }] }] },
      'expected_text', 'questions[0].options[0].description'],
    [{ questions: [{ ...choice, recommended: [0, 1] }] }, 'invalid_count', 'questions[0].recommended'],
    [{ questions: [{ ...multi, recommended: [0, 0] }] }, 'duplicate_index', 'questions[0].recommended[1]'],
    ...['0', 0.5, -1].map((index) => [
      { questions: [{ ...choice, recommended: [index] }] }, 'invalid_index', 'questions[0].recommended[0]',
    ]),
  ];
  for (const [input, code, path] of cases) {
    assert.deepEqual(validateAskParams(input), { ok: false, code, path });
  }
});

test('A07 题量和 UTF-8 字段边界', () => {
  const questions = Array.from({ length: 8 }, (_, i) => ({ id: `q${i}`, question: '合法', type: 'text' }));
  assert.equal(validateAskParams({ questions }).ok, true);
  for (const invalid of [[], [...questions, { ...questions[0], id: 'q8' }]]) {
    assert.equal(validateAskParams({ questions: invalid }).ok, false);
  }
  assert.equal(validateAskParams({ questions: [{ ...questions[0], question: '中'.repeat(341) + 'x' }] }).ok, true);
  assert.deepEqual(validateAskParams({ questions: [{ ...questions[0], question: '中'.repeat(342) }] }), {
    ok: false, code: 'field_too_large', path: 'questions[0].question',
  });
});

test('A07 JSON 整体 32767/32768/32769 字节，包括转义', () => {
  const questions = Array.from({ length: 8 }, (_, i) => ({
    id: `q${i}`, question: '问题', options: Array.from({ length: 8 }, (_, j) => ({ label: `o${j}`, description: '' })),
  }));
  const raw = { questions };
  let remaining = 32767 - Buffer.byteLength(JSON.stringify(raw));
  for (const option of questions.flatMap((question) => question.options)) {
    const size = Math.min(remaining, 512);
    option.description = '"'.repeat(Math.floor(size / 2)) + 'a'.repeat(size % 2);
    remaining -= size;
  }
  assert.equal(remaining, 0);
  for (const bytes of [32767, 32768, 32769]) {
    assert.equal(Buffer.byteLength(JSON.stringify(raw)), bytes);
    assert.equal(validateAskParams(raw).ok, bytes <= 32768);
    questions[0].options[0].description += 'a';
  }
});

test('A08 拒绝控制字符、孤立 surrogate、原型字段和循环值', () => {
  for (const input of ['\x00', '\x1b]52;c;abc\x07', '\x9b', '\u202e', '\u2067', '\ud800', '\udfff']) {
    assert.deepEqual(validateAskParams({ questions: [{ ...choice, question: `问${input}` }] }), {
      ok: false, code: 'unsafe_text', path: 'questions[0].question',
    });
  }
  const cyclic = { questions: [] };
  cyclic.questions.push(cyclic);
  assert.equal(validateAskParams(cyclic).ok, false);
  assert.equal(validateAskParams(JSON.parse('{"questions":[],"__proto__":{}}')).ok, false);
  const question = '👨‍👩‍👧‍👦\n✌️ e\u0301';
  const parsed = validateAskParams({ questions: [{ id: 'q', question, type: 'text' }] });
  assert.equal(parsed.questions[0].question, question);
});
