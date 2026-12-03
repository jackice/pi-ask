import assert from 'node:assert/strict';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall, getCurrentTools } from '@earendil-works/pi-ai';

const result = '{"status":"submitted","answers":{"color":{"selected":["Blue"]}}}';
const askPath = '/.pi/npm/node_modules/@jackice/pi-ask/dist/index.js';
const promptPath = '/.pi/npm/node_modules/@jackice/pi-prompt/index.ts';

export default function registerInstallProbe(pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => {
    ctx.ui.notify('T15_READY', 'info');
  });
  pi.on('before_agent_start', (event, ctx) => {
    if (event.messageType !== 'user') return;
    const { prompt } = event;
    const editor = ctx.ui.getEditorComponent();
    faux.setResponses([
      (context) => {
        assert.ok(['baseline', 'submit', 'removed', 'rollback'].includes(prompt), prompt);
        assert.ok(editor, 'pi-prompt custom editor is absent');
        const [command] = pi.getCommands().filter(({ name }) => name === 'prompt-ui');
        assert.ok(command?.sourceInfo?.path.endsWith(promptPath), JSON.stringify(command));
        const asks = pi.getAllTools().filter(({ name }) => name === 'ask');
        assert.equal(asks.length, prompt === 'submit' ? 1 : 0);
        if (prompt === 'submit') assert.ok(asks[0]!.sourceInfo?.path.endsWith(askPath), JSON.stringify(asks[0]?.sourceInfo));
        const active = getCurrentTools(context.messages).filter(({ name }) => name === 'ask');
        assert.equal(active.length, prompt === 'submit' ? 1 : 0, 'model-visible ask state');
        if (prompt !== 'submit') return fauxAssistantMessage(`T15_${prompt.toUpperCase()}_OK`);
        return fauxAssistantMessage([fauxToolCall('ask', { questions: [{
          id: 'color', question: 'T15_CHOOSE_COLOR', options: [{ label: 'Red' }, { label: 'Blue' }],
        }] })]);
      },
      (context) => {
        assert.equal(ctx.ui.getEditorComponent(), editor);
        const messages = context.messages.filter((message) => message.role === 'toolResult' && message.toolName === 'ask');
        assert.equal(messages.length, 1);
        const [answer] = messages;
        assert.ok(answer && answer.role === 'toolResult');
        assert.equal(answer.isError, false);
        assert.deepEqual(answer.content, [{ type: 'text', text: result }]);
        return fauxAssistantMessage('T15_SUBMIT_OK');
      },
    ]);
  });
}
