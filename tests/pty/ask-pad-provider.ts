import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { Type } from 'typebox';

import { encodeSubmitted } from '../../src/result.ts';
import { renderAskResult } from '../../src/history.ts';
import { validateAskParams } from '../../src/schema.ts';

const args = { questions: [
  { id: 'q1', question: '选择方案？', type: 'single', options: [{ label: 'A' }, { label: 'B' }] },
] };
const checked = validateAskParams(args);
if (!checked.ok) throw new Error('invalid fixture');
const result = encodeSubmitted(checked.questions, [{ selected: [0] }]);

export default function (pi: ExtensionAPI): void {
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
