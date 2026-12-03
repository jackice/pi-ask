import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall, getDeclaredTools } from '@earendil-works/pi-ai';

export default function fixture(pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => ctx.ui.notify('ASK_E2E_READY', 'info'));
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    const { prompt } = event;
    faux.setResponses([
      (context) => {
        assert.ok(getDeclaredTools(context.messages).some(({ name }) => name === 'ask'));
        return fauxAssistantMessage([fauxToolCall('ask', { questions: [{ id: 'database', question: 'ASK_E2E_DATABASE', options: [{ label: 'SQLite' }, { label: 'PostgreSQL' }], recommended: [0] }] })]);
      },
      (context) => {
        const results = context.messages.filter((message) => message.role === 'toolResult').filter((message) => message.toolName === 'ask');
        const result = results[0];
        assert.equal(results.length, 1);
        assert.equal(result?.isError, false);
        assert.deepEqual(result?.content, [{ type: 'text', text: prompt === 'submit'
          ? '{"status":"submitted","answers":{"database":{"selected":["PostgreSQL"]}}}'
          : prompt === 'small' ? '{"status":"unavailable","code":"viewport_too_small"}' : '{"status":"cancelled"}' }]);
        return fauxAssistantMessage('ASK_E2E_VERIFIED');
      },
    ]);
  });
}
