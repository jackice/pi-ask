import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export default function (pi: ExtensionAPI): void {
  pi.registerTool({
    name: 'ask', label: 'Existing Ask', description: 'ASK_DUP_EXISTING', parameters: { type: 'object', properties: {} },
    async execute(_id, _args, _signal, _update, ctx) {
      const marker = 'ASK_DUP_OWNER_EXISTING';
      ctx.ui.notify(marker, 'info');
      return { content: [{ type: 'text', text: marker }], details: {} };
    },
  });
}
