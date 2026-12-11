import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { Type } from 'typebox';
import { pathToFileURL } from 'node:url';

import { encodeSubmitted } from '../../src/result.ts';
import { validateAskParams } from '../../src/schema.ts';

const args = { questions: [
  { id: 'q1', question: '选择方案？', type: 'single', options: [{ label: 'A' }, { label: 'B' }] },
] };
const checked = validateAskParams(args);
if (!checked.ok) throw new Error('invalid fixture');
const result = encodeSubmitted(checked.questions, [{ selected: [0] }]);

export default async function (pi: ExtensionAPI): Promise<void> {
  const renderer = process.env.PI_ASK_TEST_ENTRY
    ? new URL('./history.js', pathToFileURL(process.env.PI_ASK_TEST_ENTRY))
    : new URL('../../src/history.ts', import.meta.url);
  const { renderAskResult } = await import(renderer.href);
  pi.registerTool({
    name: 'ask-history',
    label: 'Ask',
    description: 'Ask history padding fixture',
    parameters: Type.Object({ questions: Type.Array(Type.Any()) }),
    defaultActive: true,
    renderShell: 'self',
    renderResult: renderAskResult,
    async execute() {
      return result;
    },
  });
  const faux = fauxProvider({ provider: 'ask-pad', models: [{ id: 'local' }] });
  faux.setResponses([
    fauxAssistantMessage(fauxToolCall('ask-history', args, { id: 'ask-pad-call' }), { stopReason: 'toolUse' }),
    fauxAssistantMessage('ASK_PAD_DONE'),
  ]);
  pi.registerProvider(faux.provider);
}
