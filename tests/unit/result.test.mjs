import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeSubmitted } from '../../src/result.ts';
import { validateAskParams } from '../../src/schema.ts';

const parsed = validateAskParams({ questions: [
  { id: 'features', question: '功能？', type: 'multi', options: [{ label: 'Other' }, { label: '日志' }] },
  { id: 'more', question: '补充？', type: 'text' },
] });
assert.equal(parsed.ok, true);
const { questions } = parsed;

test('A02/A05 保留 Other 语义，并按索引排序选项与备注', () => {
  const result = encodeSubmitted(questions, [
    { selected: [1, 0], notes: [{ option: 1, text: '备注' }], other: '自定义' },
    { selected: [], text: '👨‍👩‍👧‍👦\r\n继续' },
  ]);
  assert.deepEqual(result, {
    content: [{ type: 'text', text: '{"status":"submitted","answers":{"features":{"selected":["Other","日志"],"other":"自定义","notes":[{"option":"日志","text":"备注"}]},"more":{"text":"👨‍👩‍👧‍👦\\n继续"}}}' }],
    details: { version: 1, status: 'submitted', questions: [{ id: 'features', question: '功能？' }, { id: 'more', question: '补充？' }] },
  });
});

test('A04 拒绝缺答、越界、重复选项及未选选项的备注', () => {
  const text = { selected: [], text: '答案' };
  for (const answer of [
    { selected: [] }, { selected: [2] }, { selected: [0, 0] },
    { selected: [0], notes: [{ option: 1, text: '备注' }] }, { selected: [0], other: '\n  ' },
  ]) assert.equal(encodeSubmitted(questions, [answer, text]), undefined);
  assert.equal(encodeSubmitted(questions, [{ selected: [0] }]), undefined);
});

test('A07 拒绝超限字段与超限结果而不截断内容', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ id: `q${i}`, question: '补充？', type: 'text' }));
  const answers = many.map(() => ({ selected: [], text: '"'.repeat(2048) }));
  assert.equal(encodeSubmitted(many, answers), undefined);
  assert.equal(encodeSubmitted(questions, [{ selected: [0] }, { selected: [], text: '中'.repeat(683) }]), undefined);
});

test('A07 编辑预算允许未答题，且与提交共享转义后的 32 KiB 边界', async () => {
  const { fitsAnswerBudget } = await import('../../src/result.ts');
  const many = Array.from({ length: 8 }, (_, i) => ({ id: `q${i}`, question: '补充？', type: 'text' }));
  const blank = { selected: [] };
  assert.equal(fitsAnswerBudget(many, many.map(() => blank)), true);
  assert.equal(encodeSubmitted(many, many.map(() => blank)), undefined);
  const firstSeven = many.slice(0, 7).map(() => ({ selected: [], text: '"'.repeat(2048) }));
  assert.equal(fitsAnswerBudget(many, [...firstSeven, blank]), true);
  const base = encodeSubmitted(many, [...firstSeven, { selected: [], text: 'x' }]);
  const fixed = Buffer.byteLength(base.content[0].text) - 1;
  for (const size of [32767, 32768, 32769]) {
    const remaining = size - fixed - 3;
    const text = '中' + '"'.repeat(Math.floor(remaining / 2)) + 'x'.repeat(remaining % 2);
    const drafts = [...firstSeven, { selected: [], text }];
    const result = encodeSubmitted(many, drafts);
    assert.equal(fitsAnswerBudget(many, drafts), size <= 32768);
    assert.equal(result && Buffer.byteLength(result.content[0].text), size <= 32768 ? size : undefined);
  }
  assert.equal(fitsAnswerBudget(questions, [{ selected: [], notes: [{ option: 0, text: '孤立' }] }, blank]), false);
});
