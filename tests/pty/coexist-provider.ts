import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

const question = { id: 'color', question: 'T12_CHOOSE_COLOR', options: [{ label: 'Amber' }, { label: 'Blue' }] };
const review = { requestId: 'coexist-review', generation: '1', stage: 'plan', revision: 1, path: 'review.md' };

export default function fixture(pi: ExtensionAPI): void {
  const trace = (event: object) => appendFileSync('events.jsonl', JSON.stringify(event) + '\n');
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  let promptEditor: unknown;
  pi.on('session_start', (_, ctx) => {
    const tools = pi.getAllTools().filter(({ name }) => ['session_todo', 'bash', 'ask'].includes(name));
    const commands = pi.getCommands().filter(({ name }) => ['session-todo', 'prompt-ui', 'tool-ui-migrate', 'annotate', 'annotate-last'].includes(name));
    promptEditor = ctx.ui.getEditorComponent();
    trace({ event: 'ready', tools: tools.map(({ name, sourceInfo }) => ({ name, sourceInfo })), commands, promptEditor: !!promptEditor });
    ctx.ui.notify('T12_READY', 'info');
  });
  pi.on('tool_execution_start', ({ toolName, toolCallId }) => trace({ event: 'start', toolName, toolCallId }));
  pi.on('tool_result', ({ toolName, toolCallId, content, isError }) => trace({ event: 'result', toolName, toolCallId, content, isError }));
  pi.on('before_agent_start', (event, ctx) => {
    if (event.messageType !== 'user') return;
    const editor = ctx.ui.getEditorComponent();
    trace({ event: 'prompt', text: event.prompt, promptEditorRestored: editor !== undefined && editor === promptEditor });
    const ask = fauxToolCall('ask', { questions: [question] }, { id: `${event.prompt}-ask` });
    const bash = fauxToolCall('bash', { command: 'printf unexpected > gate-executed' }, { id: `${event.prompt}-bash` });
    const done = `T12_BATCH_DONE_${event.prompt}`;
    switch (event.prompt) {
      case 'seed-fixture':
        faux.setResponses([
          fauxAssistantMessage(fauxToolCall('session_todo', { action: 'init', phases: [{ name: 'Fixture', tasks: [{ content: 'T12 HUD task' }] }] })),
          fauxAssistantMessage(fauxToolCall('write', { path: 'card.txt', content: 'T12 fixed file content\n' })),
          fauxAssistantMessage(fauxToolCall('read', { path: 'card.txt' })),
          fauxAssistantMessage('T12_SEEDED'),
        ]);
        break;
      case 'ask-first':
        faux.setResponses([fauxAssistantMessage([ask, bash]), fauxAssistantMessage(done)]);
        break;
      case 'gate-first':
        faux.setResponses([fauxAssistantMessage([bash, ask]), fauxAssistantMessage(done)]);
        break;
      case 'gate-only':
        faux.setResponses([fauxAssistantMessage(bash), fauxAssistantMessage(done)]);
        break;
      case 'editor-restored-gate-only':
      case 'editor-restored-ask-first':
      case 'editor-restored-gate-first':
        faux.setResponses([fauxAssistantMessage(`T12_EDITOR_CONFIRMED_${event.prompt}`)]);
        break;
      default:
        trace({ event: 'unexpected-prompt', text: event.prompt });
        faux.setResponses([fauxAssistantMessage('T12_UNEXPECTED_PROMPT')]);
    }
  });

  pi.registerCommand('coexist-review', {
    description: 'Open the fixed document review fixture',
    async handler(args) {
      assert.equal(args, '');
      pi.events.emit('pi-annotate:review:open', { protocolVersion: 1, generation: review.generation, request: review });
    },
  });
  for (const kind of ['ack', 'ready', 'decision'] as const) {
    pi.events.on(`pi-annotate:review:${kind}`, (value: unknown) => {
      trace({ event: `review-${kind}`, value });
      if (kind === 'decision') {
        const decision = value as { requestId: string; generation: string; action: string };
        assert.equal(decision.action, 'exit');
        pi.events.emit('pi-annotate:review:decision-result', { protocolVersion: 1, requestId: decision.requestId, generation: decision.generation, accepted: true });
      }
    });
  }
}
