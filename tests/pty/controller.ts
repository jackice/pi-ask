import assert from 'node:assert/strict';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { runAsk, type AskHost } from '../../src/controller.ts';

const questions = [{ id: 'q', question: 'Fixture?', type: 'text' }] as const;

function hostFor(
  ctx: ExtensionContext, surface: object, trigger: (key: string) => void, beforeAttach?: () => void,
): AskHost {
  return {
    surface,
    show(factory) {
      return ctx.ui.custom<void>((tui, _theme, _keys, done) => {
        beforeAttach?.();
        const interaction = factory({
          done() {
            process.stderr.write('T06_DONE_CALLED\n');
            done(undefined);
          },
          requestRender() { tui.requestRender(); },
        });
        return {
          render: () => interaction?.read() ? ['T06_ACTIVE'] : [],
          invalidate() {},
          handleInput(key: string) {
            if (key === '\x1b') interaction?.dispatch({ type: 'cancel' });
            else if (key === 's' && interaction) {
              interaction.dispatch({ type: 'enter' });
              interaction.dispatch({ type: 'insert', text: '实机答案👨‍👩‍👧‍👦' });
              interaction.dispatch({ type: 'saveEdit' });
              interaction.dispatch({ type: 'enter' });
            } else trigger(key);
          },
          dispose() { interaction?.dispose(); },
        };
      });
    },
  };
}

export default function (pi: ExtensionAPI): void {
  const surface = {};
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('before_agent_start', (event) => {
    const prompt = event.messageType === 'user' ? event.prompt : undefined;
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('t06_ask', { duringFactory: prompt === 'factory-abort' })]),
      (context) => {
        if (prompt === 'submit') {
          const results = context.messages.filter((message) => message.role === 'toolResult')
            .filter((message) => message.toolName === 't06_ask');
          assert.equal(results.length, 1);
          assert.equal(results[0]?.isError, false);
          assert.deepEqual(results[0]?.content, [{
            type: 'text', text: '{"status":"submitted","answers":{"q":{"text":"实机答案👨‍👩‍👧‍👦"}}}',
          }]);
        }
        return fauxAssistantMessage('T06_TURN_DONE');
      },
    ]);
  });
  pi.on('session_start', (_event, ctx) => ctx.ui.notify('T06_READY', 'info'));
  pi.registerCommand('qa-reset', {
    description: 'Exercise host-owned custom component removal',
    async handler(_args, ctx) {
      const host = hostFor(ctx, surface, (key) => {
        if (key === 'r') void ctx.newSession().then(
          () => process.stderr.write('T06_NEW_SESSION_READY\n'),
          () => process.stderr.write('T06_RESET_FAILED\n'),
        );
      });
      const result = await runAsk(host, questions);
      process.stderr.write(`T06_RESET_${result.status}\n`);
    },
  });
  pi.registerCommand('qa-check', {
    description: 'Confirm the restored editor handled input',
    async handler(_args, ctx) { ctx.ui.notify('T06_EDITOR_INPUT_OK', 'info'); },
  });
  pi.registerTool({
    name: 't06_ask', label: 'T06 fixture', description: 'Exercise the ask controller',
    parameters: { type: 'object', properties: { duringFactory: { type: 'boolean' } } },
    executionMode: 'sequential', exposure: 'model-only',
    async execute(_id, args, signal, _update, ctx) {
      if (!signal) throw new Error('Missing host signal');
      ctx.ui.setEditorText('T06_EDITOR_RESTORED');
      const host = hostFor(ctx, surface, (key) => { if (key === 'x') ctx.abort(); },
        args.duringFactory ? () => ctx.abort() : undefined);
      try {
        const result = await runAsk(host, questions, signal);
        process.stderr.write(`T06_RESULT_${result.status}\n`);
        if (result.status === 'submitted') return result.result;
        return { content: [{ type: 'text', text: result.status }], details: {} };
      } catch (error) {
        if (signal.aborted && error === signal.reason) process.stderr.write('T06_ABORT_SIGNAL\n');
        throw error;
      }
    },
  });
}
