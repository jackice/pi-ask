import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Case = {
  questions: Json[];
  expected: Json;
};

const CASES: Record<string, Case> = {
  single: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_SINGLE', options: [{ label: 'Alpha' }, { label: 'Beta' }], recommended: [1] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['Beta'] } } },
  },
  multi: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_MULTI', type: 'multi', options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['A', 'B'] } } },
  },
  other: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_OTHER', options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'submitted', answers: { q0: { other: '自定义' } } },
  },
  note: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_NOTE', type: 'multi', options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['A'], notes: [{ option: 'A', text: '备注' }] } } },
  },
  text: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_TEXT', type: 'text' }],
    expected: { status: 'submitted', answers: { q0: { text: '兼容旧数据👨‍👩‍👧‍👦\n继续' } } },
  },
  discuss: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_DISCUSS', options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'discuss', text: '讨论内容' },
  },

  unanswered: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_UNANSWERED', type: 'multi', options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'cancelled' },
  },
  blanktext: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_BLANKTEXT', type: 'text' }],
    expected: { status: 'cancelled' },
  },
  badedit: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_BADEDIT', type: 'text' }],
    expected: { status: 'cancelled' },
  },
  'cancel-edit': {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_CANCELEDIT', type: 'text' }],
    expected: { status: 'cancelled' },
  },
  'cancel-review': {
    questions: [
      { id: 'q0', question: 'ASK_ACCEPT_REVIEW_1', options: [{ label: 'A' }, { label: 'B' }] },
      { id: 'q1', question: 'ASK_ACCEPT_REVIEW_2', options: [{ label: 'C' }, { label: 'D' }] },
    ],
    expected: { status: 'cancelled' },
  },
  'reload-gate': {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_RELOAD', options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['A'] } } },
  },
  'new-gate': {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_NEW', options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['A'] } } },
  },
  'quit-gate': {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_QUIT', options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['A'] } } },
  },


  keys: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_KEYS', type: 'multi', options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['B'], notes: [{ option: 'B', text: 'note' }] } } },
  },
  paging: {
    questions: [{ id: 'q0',
      question: 'ASK_ACCEPT_PAGING\n' + Array.from({ length: 14 }, (_, i) => `DESC_${String(i + 1).padStart(2, '0')}`).join('\n') + '\nDESC_END',
      options: [{ label: 'A' }, { label: 'B' }] }],
    expected: { status: 'submitted', answers: { q0: { selected: ['A'] } } },
  },
  resize: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_RESIZE', type: 'text' }],
    expected: { status: 'submitted', answers: { q0: { text: 'draft' } } },
  },
  unicode: {
    questions: [{ id: 'q0', question: 'ASK_ACCEPT_UNICODE', type: 'text' }],
    expected: { status: 'submitted', answers: { q0: { text: '中文👨‍👩‍👧‍👦e\u0301✌️' } } },
  },

  three: {
    questions: [
      { id: 'q0', question: 'ASK_ACCEPT_THREE_1', options: [{ label: 'A' }, { label: 'B' }] },
      { id: 'q1', question: 'ASK_ACCEPT_THREE_2', type: 'multi', options: [{ label: 'C' }, { label: 'D' }] },
      { id: 'q2', question: 'ASK_ACCEPT_THREE_3', type: 'text' },
    ],
    expected: { status: 'submitted', answers: { q0: { selected: ['A'] }, q1: { selected: ['C', 'D'] }, q2: { text: '完成' } } },
  },
  'review-edit': {
    questions: [
      { id: 'q1', question: 'ASK_ACCEPT_REVIEW_EDIT_1', options: [{ label: 'A' }, { label: 'B' }] },
      { id: 'q2', question: 'ASK_ACCEPT_REVIEW_EDIT_2', options: [{ label: 'C' }, { label: 'D' }] },
    ],
    expected: { status: 'submitted', answers: { q1: { selected: ['B'] }, q2: { selected: ['C'] } } },
  },
  'review-missing': {
    questions: [
      { id: 'q1', question: 'ASK_ACCEPT_REVIEW_MISSING_1', options: [{ label: 'A' }, { label: 'B' }] },
      { id: 'q2', question: 'ASK_ACCEPT_REVIEW_MISSING_2', options: [{ label: 'E' }, { label: 'F' }] },
      { id: 'q3', question: 'ASK_ACCEPT_REVIEW_MISSING_3', options: [{ label: 'C' }, { label: 'D' }] },
    ],
    expected: {
      status: 'submitted',
      answers: { q1: { selected: ['A'] }, q2: { selected: ['F'] }, q3: { selected: ['C'] } },
    },
  },
};

export default function fixture(pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    const name = event.prompt;
    const current = CASES[name];
    assert.ok(current, name);
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('ask', { questions: current.questions })]),
      (context) => {
        const results = context.messages.filter((message) => message.role === 'toolResult')
          .filter((message) => message.toolName === 'ask');
        assert.equal(results.length, 1, `${name}: tool result count`);
        const block = results[0]?.content?.[0];
        assert.ok(block && block.type === 'text', `${name}: text result`);
        assert.deepEqual(JSON.parse(block.text), current.expected, name);
        process.stderr.write(`ASK_ACCEPT_${name}_DONE\n`);
        return fauxAssistantMessage(`ASK_ACCEPT_${name}_TURN_DONE`);
      },
    ]);
  });
  pi.on('session_start', (_, ctx) => ctx.ui.notify('ASK_ACCEPT_READY', 'info'));
}
