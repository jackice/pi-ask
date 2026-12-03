import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

export default function fixture(pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('ask', { questions: [] })]),
      (context) => {
        const result = context.messages.filter((message) => message.role === 'toolResult').at(-1);
        assert.equal(result?.toolName, 'ask');
        assert.equal(result.isError, true);
        const text = result.content?.[0];
        assert.ok(text && text.type === 'text' && /not found/i.test(text.text), text?.text);
        process.stderr.write('ASK_HEADLESS_OK\n');
        return fauxAssistantMessage('ASK_HEADLESS_DONE');
      },
    ]);
  });
}
