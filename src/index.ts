import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { recoverAskSurface, runAsk, shutdownAskSurface } from './controller.ts';
import { encodeAskOutcome, renderAskCall, renderAskResult } from './history.ts';
import { createAskHost } from './host.ts';
import { askParameters, validateAskParams } from './schema.ts';

export default function registerAsk(pi: ExtensionAPI): void {
  const surface = {};
  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode === 'tui' && ctx.hasUI) recoverAskSurface(surface);
    if (ctx.mode !== 'tui' || !ctx.hasUI || pi.getAllTools().some(({ name }) => name === 'ask')) return;
    pi.registerTool({
      name: 'ask',
      label: 'Ask',
      description: 'Ask the user concise questions when a decision is needed. Do not use for authorization.',
      parameters: askParameters,
      exposure: 'model-only',
      executionMode: 'sequential',
      renderShell: 'self',
      renderCall: renderAskCall,
      renderResult: renderAskResult,
      async execute(_id, params, signal, _update, toolCtx) {
        if (signal?.aborted) throw signal.reason;
        if (toolCtx.mode !== 'tui' || !toolCtx.hasUI) {
          return encodeAskOutcome({ status: 'unavailable', code: 'unsupported_mode' });
        }
        let parsed: ReturnType<typeof validateAskParams>;
        try {
          parsed = validateAskParams(params);
        } catch {
          // 读取参数时抛错的异常对象也必须返回结构化 invalid，且不回显原始错误。
          parsed = { ok: false, code: 'expected_object', path: 'questions' };
        }
        if (!parsed.ok) return encodeAskOutcome(parsed);
        const host = createAskHost(toolCtx, surface);
        const outcome = await runAsk(host, parsed.questions, signal);
        return encodeAskOutcome(outcome.status === 'cancelled' && host.viewportTooSmall
          ? { status: 'unavailable', code: 'viewport_too_small' } : outcome);
      },
    });
  });
  pi.on('session_shutdown', () => shutdownAskSurface(surface));
}
