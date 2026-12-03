import type { AskQuestion } from './schema.ts';
import { createAskState, reduceAsk, type AskAction, type AskEffect, type AskState } from './state.ts';

type Failed = { status: 'failed'; code: 'host_error' | 'ui_error' | 'result_error' };
type Terminal = AskEffect | Failed | { status: 'aborted'; reason: unknown };
export type AskOutcome = AskEffect | Failed | { status: 'busy' }
  | { status: 'unavailable'; code: 'surface_unavailable' };

type ViewBinding = { done(): void; requestRender(): void };

export interface AskInteraction {
  read(): AskState | undefined;
  dispatch(action: AskAction): void;
  // 适配器在组件的渲染或输入边界捕获异常后调用，不传递原始错误。
  fail(): void;
  // 仅当宿主已移除组件时通知；也允许作为正常 done 引发的 dispose 回调。
  dispose(): void;
}

export interface AskHost {
  // 不同适配器实例必须对同一个实际 UI 使用同一对象，不用会话 ID。
  readonly surface: object;
  // done 只请求关闭，即使 factory 内同步调用也必须安全；show 成功表示已实际关闭。
  // factory 返回 undefined 时不启用交互（可能已有关闭请求，或该世代已失效）。
  // factory 前抛错或拒绝表示未安装；factory 后发生这类错误意味着不能确认关闭。
  show(factory: (binding: ViewBinding) => AskInteraction | undefined): Promise<void>;
}

const isolated = Symbol('isolated surface');
const surfaces = new WeakMap<object, AskRun | typeof isolated>();

/** 调用方先验证参数和宿主能力；本入口同步占用 surface，之后才调用宿主。 */
export function runAsk(host: AskHost, questions: readonly AskQuestion[], signal?: AbortSignal): Promise<AskOutcome> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const { surface } = host;
  const current = surfaces.get(surface);
  if (current === isolated) return Promise.resolve({ status: 'unavailable', code: 'surface_unavailable' });
  if (current) return Promise.resolve({ status: 'busy' });
  const run = new AskRun(surface, signal);
  surfaces.set(surface, run);
  return run.start(host, questions);
}

/** 接入宿主的 session_shutdown；编辑态也直接取消，不模拟按键。 */
export function shutdownAskSurface(surface: object): void {
  const run = surfaces.get(surface);
  if (run && run !== isolated) run.shutdown();
}

/** 只在宿主独立确认残留组件已经移除后调用；不能释放正在运行的 lease。 */
export function recoverAskSurface(surface: object): boolean {
  return surfaces.get(surface) === isolated && surfaces.delete(surface);
}

// 每次运行的对象身份就是独立世代令牌。清理后晚到回调只保有已清空的运行对象。
class AskRun {
  private surface: object | undefined;
  private signal: AbortSignal | undefined;
  private state: AskState | undefined;
  private binding: ViewBinding | undefined;
  private presented = false;
  private requestedClose = false;
  private terminal: Terminal | undefined;
  private delivery: { resolve(outcome: AskOutcome): void; reject(reason: unknown): void } | undefined;

  constructor(surface: object, signal: AbortSignal | undefined) {
    this.surface = surface;
    this.signal = signal;
  }

  start(host: AskHost, questions: readonly AskQuestion[]): Promise<AskOutcome> {
    const completion = Promise.withResolvers<AskOutcome>();
    this.delivery = completion;
    this.signal?.addEventListener('abort', this.onAbort, { once: true });
    const early = this.terminal ?? this.visibleAbort();
    if (early) {
      this.release(early);
      return completion.promise;
    }
    try {
      this.state = createAskState(questions);
    } catch {
      this.release(this.terminal ?? this.visibleAbort() ?? { status: 'failed', code: 'result_error' });
      return completion.promise;
    }
    if (this.terminal) {
      this.release(this.terminal);
      return completion.promise;
    }
    try {
      // 即使 dispose 独立结算，也必须消费剩余 show Promise 的拒绝。
      void host.show(this.attach).then(this.closeConfirmed, this.closeFailed);
    } catch {
      this.closeFailed();
    }
    return completion.promise;
  }

  shutdown(): void {
    this.finish(this.visibleAbort() ?? { status: 'cancelled' });
  }

  private visibleAbort(): { status: 'aborted'; reason: unknown } | undefined {
    if (this.signal?.aborted) return { status: 'aborted', reason: this.signal.reason };
    return undefined;
  }

  private onAbort = (): void => {
    const abort = this.visibleAbort();
    if (abort) this.finish(abort);
  };

  private attach = (binding: ViewBinding): AskInteraction | undefined => {
    if (!this.delivery || this.presented) return undefined;
    this.presented = true;
    this.binding = binding;
    if (this.terminal) this.requestClose();
    else this.onAbort();
    if (!this.state) return undefined;
    return { read: () => this.state, dispatch: this.dispatch, fail: this.fail, dispose: this.dispose };
  };

  private dispatch = (action: AskAction): void => {
    const { state, binding } = this;
    if (!state || !binding) return;
    if (this.signal?.aborted) {
      this.onAbort();
      return;
    }
    let next;
    try {
      next = reduceAsk(state, action);
    } catch {
      this.finish(this.visibleAbort() ?? { status: 'failed', code: 'result_error' });
      return;
    }
    if (!this.state) return;
    const terminal = this.visibleAbort() ?? next.effect; // 提交前同步复核，不依赖监听器顺序。
    if (terminal) {
      this.finish(terminal);
    } else if (next.state !== state) {
      this.state = next.state;
      try {
        binding.requestRender();
      } catch {
        this.fail();
      }
    }
  };

  private fail = (): void => {
    if (!this.state) return;
    this.finish(this.visibleAbort() ?? { status: 'failed', code: 'ui_error' });
  };

  private finish(outcome: Terminal): void {
    if (!this.delivery || this.terminal) return;
    this.terminal = outcome;
    this.state = undefined;
    this.requestClose();
  }

  private requestClose(): void {
    const binding = this.binding;
    if (!binding) return; // factory 尚未调用，attach 会接手关闭请求。
    this.binding = undefined;
    this.requestedClose = true;
    try {
      binding.done();
    } catch {
      this.closeFailed();
    }
  }

  private dispose = (): void => {
    // 宿主主动移除时无需 done；正常 done 引发的 dispose 仍须等待 show 确认。
    if (!this.requestedClose) this.closeConfirmed();
  };

  private closeConfirmed = (): void => {
    if (!this.delivery) return;
    this.release(this.terminal ?? this.visibleAbort() ?? { status: 'cancelled' });
  };

  private closeFailed = (): void => {
    if (!this.delivery) return;
    const first = this.terminal;
    const abort = first?.status === 'aborted' ? first : first === undefined ? this.visibleAbort() : undefined;
    // factory 前无组件；之后若不能确认关闭，禁止下一问覆盖残留 UI。
    this.release(abort ?? { status: 'failed', code: 'host_error' }, this.presented);
  };

  private release(outcome: Terminal, quarantine = false): void {
    const { surface, delivery } = this;
    if (!surface || !delivery) return;
    this.delivery = undefined;
    this.signal?.removeEventListener('abort', this.onAbort);
    this.signal = undefined;
    this.surface = undefined;
    this.state = undefined;
    this.binding = undefined;
    this.terminal = undefined;
    if (surfaces.get(surface) === this) {
      if (quarantine) surfaces.set(surface, isolated);
      else surfaces.delete(surface);
    }
    if (outcome.status === 'aborted') delivery.reject(outcome.reason);
    else delivery.resolve(outcome);
  }
}
