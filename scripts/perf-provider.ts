import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall, getDeclaredTools } from '@earendil-works/pi-ai';

export default function fixture(pi: ExtensionAPI): void {
  const faux = fauxProvider();
  let asks = 0;
  let completed = 0;
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => {
    ctx.ui.setWidget('perf-pty', ['PERF_HOST_BELOW'], { placement: 'belowEditor' });
  });
  pi.on('tool_call', (event) => {
    if (event.toolName !== 'ask') return;
    asks++;
    process.stderr.write(`PERF_INIT_NS=${process.hrtime.bigint()}\n`);
  });
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    const submit = event.prompt === 'perf-submit';
    const ids = submit ? ['SUBMIT'] : ['ALPHA', 'BETA', 'GAMMA'];
    const questions = ids.map((id, index) => ({
      id, question: `PERF_${id}`, type: submit ? 'single' : 'multi', recommended: [0],
      options: ['One', 'Two', 'Three', 'Four'].map(label => ({ label: `${label}${index + 1}` })),
    }));
    faux.setResponses([
      (context) => {
        assert.ok(getDeclaredTools(context.messages).some(({ name }) => name === 'ask'));
        return fauxAssistantMessage([fauxToolCall('ask', { questions })]);
      },
      (context) => {
        const result = context.messages.filter(message => message.role === 'toolResult').at(-1);
        assert.equal(result?.toolName, 'ask');
        const expected = submit ? { status: 'submitted', answers: { SUBMIT: { selected: ['One1'] } } }
          : { status: 'cancelled' };
        assert.deepEqual(result?.content, [{ type: 'text', text: JSON.stringify(expected) }]);
        return fauxAssistantMessage('PERF_TURN_DONE');
      },
    ]);
  });
  pi.on('agent_end', (event) => {
    completed++;
    assert.equal(faux.state.callCount, 2 * completed);
    assert.equal(asks, completed);
    // A test suffix outside the custom component; never used to acknowledge key/frame latency.
    process.stderr.write(`PERF_COUNTS=${completed},${asks},${faux.state.callCount};MESSAGES=${event.messages.length}\n`);
  });
}
