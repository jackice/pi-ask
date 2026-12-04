import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';

export default function (pi: ExtensionAPI): void {
  const faux = fauxProvider();
  pi.registerProvider(faux.provider);
  pi.on('session_start', (_, ctx) => ctx.ui.notify('MAN8_READY', 'info'));
  pi.on('before_agent_start', (event) => {
    if (event.messageType !== 'user' || event.prompt !== 'man8') return;
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('ask', { questions: Array.from({ length: 8 }, (_, i) => ({
        id: `q${i + 1}`, question: `MAN_Q${i + 1}`, options: [
          { label: `A${i + 1}`, description: 'Choice A with a longer description for layout pressure.' },
          { label: `B${i + 1}`, description: 'Choice B with a longer description for layout pressure.' },
          { label: `C${i + 1}`, description: 'Choice C with a longer description for layout pressure.' },
          { label: `D${i + 1}`, description: 'Choice D with a longer description for layout pressure.' },
        ], recommended: [0],
      })) })]),
      fauxAssistantMessage('MAN8_DONE'),
    ]);
  });
}
