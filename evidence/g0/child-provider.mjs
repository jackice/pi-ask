import assert from 'node:assert/strict';

export async function register(runtime, manifest) {
  const { fauxAssistantMessage, fauxProvider, fauxToolCall, getDeclaredTools } = await import(process.env.G0_CHILD_AI_URL);
  const faux = fauxProvider({ provider: manifest.model.provider, api: 'faux',
    models: [{ id: manifest.model.id, reasoning: false }] });
  runtime.registerNativeProvider(faux.provider);
  faux.setResponses([
    (context) => {
      assert.deepEqual(getDeclaredTools(context.messages).map((tool) => tool.name), ['read']);
      return fauxAssistantMessage([fauxToolCall('ask', { name: 'fixture' })], { stopReason: 'toolUse' });
    },
    (context) => {
      const result = context.messages.find((message) => message.role === 'toolResult' && message.toolName === 'ask');
      assert.equal(result?.isError, true);
      assert.deepEqual(result.content, [{ type: 'text', text: 'Tool ask not found' }]);
      return fauxAssistantMessage('G0_DETACHED_SETTLED');
    },
  ]);
}
