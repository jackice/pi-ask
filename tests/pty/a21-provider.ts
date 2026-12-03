import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

export default function (pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => ctx.ui.notify('ASK_A21_READY', 'info'));
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('ask', { questions: [{
        id: 'database', question: 'DATABASE?', options: [
          { label: 'A', description: 'PostgreSQL' },
          { label: 'B', description: 'SQLite' },
        ],
      }] })]),
      (context) => {
        const ask = context.messages.filter((message) => message.role === 'toolResult')
          .filter((message) => message.toolName === 'ask').at(-1);
        const block = ask?.content?.[0];
        assert.ok(block && block.type === 'text' && /submitted/.test(block.text), block?.text);
        return fauxAssistantMessage([fauxToolCall('bash', { command: 'printf ok > a21-marker' })]);
      },
      (context) => {
        const bash = context.messages.filter((message) => message.role === 'toolResult')
          .filter((message) => message.toolName === 'bash').at(-1);
        assert.ok(bash?.isError, JSON.stringify(bash?.content));
        process.stderr.write('ASK_A21_DONE\n');
        return fauxAssistantMessage('ASK_A21_TURN_DONE');
      },
    ]);
  });
}
