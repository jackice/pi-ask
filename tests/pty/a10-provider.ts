import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

const question = (id: string, label: string) => ({ questions: [{
  id, question: `A10_QUESTION_${id.toUpperCase()}`, options: [{ label: `${label}1` }, { label: `${label}2` }],
}] });

export default function (pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => ctx.ui.notify('A10_READY', 'info'));
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('ask', question('q1', 'First')), fauxToolCall('ask', question('q2', 'Second'))]),
      (context) => {
        const results = context.messages.filter((message) => message.role === 'toolResult')
          .filter((message) => message.toolName === 'ask');
        assert.equal(results.length, 2);
        assert.match(results[0]?.content?.[0]?.text ?? '', /First2/);
        assert.match(results[1]?.content?.[0]?.text ?? '', /Second1/);
        process.stderr.write('A10_DONE\n');
        return fauxAssistantMessage('A10_TURN_DONE');
      },
    ]);
  });
}
