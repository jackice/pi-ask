import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

export default function (pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => ctx.ui.notify('A18_READY', 'info'));
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    if (event.prompt === 'focus') {
      faux.setResponses([fauxAssistantMessage('A18_FOCUS_OK')]);
      return;
    }
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('bash', { command: 'printf A18_BASH' })]),
      fauxAssistantMessage([fauxToolCall('write', { path: 'a18.txt', content: 'A18_WRITE' })]),
      fauxAssistantMessage([fauxToolCall('ask', { questions: [{
        id: 'layout', question: 'A18_QUESTION', options: [{ label: 'One' }, { label: 'Two' }],
      }] })]),
      (context) => {
        const ask = context.messages.filter((message) => message.role === 'toolResult')
          .filter((message) => message.toolName === 'ask').at(-1);
        const block = ask?.content?.[0];
        assert.ok(block && block.type === 'text' && /submitted/.test(block.text), block?.text);
        return fauxAssistantMessage('A18_DONE');
      },
    ]);
  });
}
