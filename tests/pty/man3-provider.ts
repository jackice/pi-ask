import { writeFileSync } from 'node:fs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

const questions = [
  { id: 'one', question: 'MAN_SINGLE', options: [{ label: 'A' }, { label: 'B' }] },
  { id: 'two', question: 'MAN_MULTI', type: 'multi' as const, options: [{ label: 'C' }, { label: 'D' }] },
  { id: 'three', question: 'MAN_TEXT', type: 'text' as const },
];

export default function (pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => ctx.ui.notify('MAN3_READY', 'info'));
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    if (event.prompt === 'man3') {
      faux.setResponses([
        fauxAssistantMessage([fauxToolCall('ask', { questions })]),
        (context) => {
          const result = context.messages.filter((m) => m.role === 'toolResult')
            .filter((m) => m.toolName === 'ask').at(-1);
          const text = result?.content?.[0]?.text ?? '';
          if (process.env.MAN3_RESULT_FILE) writeFileSync(process.env.MAN3_RESULT_FILE, text);
          process.stderr.write(`MAN3_RESULT ${text}\n`);
          return fauxAssistantMessage('MAN3_DONE');
        },
      ]);
      return;
    }
    if (event.prompt === 'deny') {
      faux.setResponses([
        fauxAssistantMessage([fauxToolCall('bash', { command: 'printf ok > man-marker' })]),
        (context) => {
          const result = context.messages.filter((m) => m.role === 'toolResult')
            .filter((m) => m.toolName === 'bash').at(-1);
          process.stderr.write(result?.isError ? 'MAN_DENY_OK\n' : 'MAN_DENY_LEAKED\n');
          return fauxAssistantMessage(result?.isError ? 'MAN_DENY_DONE' : 'MAN_DENY_LEAKED');
        },
      ]);
    }
  });
}
