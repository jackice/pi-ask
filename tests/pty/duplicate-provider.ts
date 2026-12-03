import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

export default function (pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => ctx.ui.notify('ASK_DUP_READY', 'info'));
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('ask', {})]),
      (context) => {
        const result = context.messages.filter((message) => message.role === 'toolResult')
          .filter((message) => message.toolName === 'ask').at(-1);
        const block = result?.content?.[0];
        assert.ok(block && block.type === 'text' && /ASK_DUP_OWNER_EXISTING/.test(block.text), block?.text);
        process.stderr.write('ASK_DUP_DONE\n');
        return fauxAssistantMessage('ASK_DUP_TURN_DONE');
      },
    ]);
  });
}
