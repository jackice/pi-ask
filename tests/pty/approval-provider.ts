import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

export default function fixture(pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  let abortApproval: (() => void) | undefined;
  let abortCase = false;
  pi.on('session_start', (_, ctx) => {
    ctx.ui.onTerminalInput((input) => {
      if (input !== '\x07' || !abortApproval) return undefined;
      abortApproval();
      return { consume: true };
    });
    ctx.ui.notify('APPROVAL_READY', 'info');
  });
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user') return;
    const command = event.prompt === 'scroll'
      ? Array.from({ length: 16 }, (_, i) => `# APPROVAL_SCROLL_${String(i + 1).padStart(2, '0')}`).join('\n')
        + '\nprintf ok >> approval-marker'
      : 'printf ok >> approval-marker';
    abortCase = event.prompt === 'abort';
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('bash', { command })]),
      fauxAssistantMessage('APPROVAL_TURN_FINISHED'),
    ]);
  });
  pi.on('tool_call', (event, ctx) => {
    if (event.toolName === 'bash' && abortCase) {
      abortApproval = () => ctx.abort();
    }
  });
  pi.on('tool_execution_end', (event) => {
    if (event.toolName !== 'bash') return;
    abortApproval = undefined;
    process.stderr.write(`APPROVAL_RESULT ${JSON.stringify({ isError: event.isError, result: event.result })}\n`);
  });
  pi.registerCommand('approval-editor', {
    description: 'Check that Pi restored the editor',
    async handler(_, ctx) { ctx.ui.notify('APPROVAL_EDITOR_OK', 'info'); },
  });
}
