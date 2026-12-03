import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export default function fixture(pi: ExtensionAPI): void {
  const baseUrl = process.env.PI_ASK_TOKEN_URL;
  if (!baseUrl || !/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(baseUrl)) throw new Error('Loopback URL required');
  pi.registerProvider('ask-token-loopback', {
    baseUrl, apiKey: 'fixture-not-a-secret', api: 'openai-completions', models: [{
      id: 'g0-schema', name: 'Ask token fixture', reasoning: false, input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 16000, maxTokens: 1000,
    }],
  });
  pi.on('session_start', (_, ctx) => ctx.ui.notify('ASK_TOKEN_READY', 'info'));
}
