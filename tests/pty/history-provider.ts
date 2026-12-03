import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const options = [{ label: 'A' }, { label: 'B' }];
const CASES: Record<string, { questions: Json[]; expected: Json }> = {
  eight: {
    questions: Array.from({ length: 8 }, (_, i) => ({
      id: `q${i}`, question: `ASK_HIST_Q${i + 1}`, options,
    })),
    expected: {
      status: 'submitted',
      answers: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`q${i}`, { selected: ['A'] }])),
    },
  },
  discuss: {
    questions: [{ id: 'q0', question: 'ASK_HIST_DISCUSS', options }],
    expected: { status: 'discuss', text: '讨论历史' },
  },
  cancel: {
    questions: [{ id: 'q0', question: 'ASK_HIST_CANCEL', options }],
    expected: { status: 'cancelled' },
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
        const block = results.at(-1)?.content?.[0];
        assert.ok(block && block.type === 'text', `${name}: text result`);
        assert.deepEqual(JSON.parse(block.text), current.expected, name);
        process.stderr.write(`ASK_HIST_${name}_DONE\n`);
        return fauxAssistantMessage(`ASK_HIST_${name}_TURN_DONE`);
      },
    ]);
  });
  pi.on('session_start', (_, ctx) => ctx.ui.notify('ASK_HIST_READY', 'info'));
}
