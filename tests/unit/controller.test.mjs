import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { recoverAskSurface, runAsk, shutdownAskSurface } from '../../src/controller.ts';

const questions = [{ id: 'choice', question: '选项？', type: 'single', options: [{ label: '甲' }, { label: '乙' }] }];
const textQuestions = [{ id: 'choice', question: '补充？', type: 'text' }];
const busy = { status: 'busy' };
const cancelled = { status: 'cancelled' };
const unavailable = { status: 'unavailable', code: 'surface_unavailable' };
const hostError = { status: 'failed', code: 'host_error' };
const uiError = { status: 'failed', code: 'ui_error' };
const enter = { type: 'enter' };
const cancel = { type: 'cancel' };

function createHost(surface = {}, options = {}) {
  const completion = Promise.withResolvers();
  let factory, interaction;
  let attached = false;
  const host = {
    surface,
    doneCalls: 0,
    renders: 0,
    get presented() { return factory !== undefined; },
    get attached() { return attached; },
    show(next) {
      factory = next;
      options.onShow?.();
      return completion.promise;
    },
    mount() {
      interaction = factory({
        done() { host.doneCalls++; options.onDone?.(); },
        requestRender() { host.renders++; options.onRender?.(); },
      });
      attached = interaction !== undefined;
      return interaction;
    },
    dispose() {
      if (!attached) return;
      attached = false;
      interaction.dispose();
    },
    close() { host.dispose(); host.resolve(); },
    closeInline() { completion.resolve(); host.dispose(); },
    resolve() { attached = false; completion.resolve(); },
    reject(reason) { completion.reject(reason); },
  };
  return host;
}

function trackSettlement(promise) {
  const tracker = { settled: false };
  void promise.then(() => { tracker.settled = true; }, () => { tracker.settled = true; });
  return tracker;
}

function assertSubmitted(outcome) {
  assert.equal(outcome.status, 'submitted');
  assert.deepEqual(JSON.parse(outcome.result.content[0].text), { status: 'submitted', answers: { choice: { selected: ['甲'] } } });
}

const sameReason = expected => actual => actual === expected;

test('A10 在 show 前同步占用同一 surface；无排队且不同 surface 可独立结算', async () => {
  const surface = {};
  const competing = createHost(surface);
  let reentrant;
  const host = createHost(surface, { onShow: () => { reentrant = runAsk(competing, questions); } });
  const first = runAsk(host, questions);
  assert.deepEqual(await reentrant, busy);
  assert.equal(competing.presented, false);
  const other = createHost();
  const independent = runAsk(other, questions);
  other.mount().dispatch(enter);
  other.close();
  assertSubmitted(await independent);
  assert.deepEqual(await runAsk(competing, questions), busy);
  host.mount().dispatch(cancel);
  host.close();
  assert.deepEqual(await first, cancelled);
  const next = runAsk(competing, questions);
  competing.mount().dispatch(enter);
  competing.close();
  assertSubmitted(await next);
});

test('A09/A12 提交和取消只请求关闭一次；释放与交付都等待实际关闭', async () => {
  const host = createHost();
  const abort = new AbortController();
  const result = runAsk(host, questions, abort.signal);
  const tracker = trackSettlement(result);
  const view = host.mount();
  view.dispatch(enter);
  view.dispatch(cancel);
  view.dispatch(enter);
  view.fail();
  abort.abort(new Error('提交后中断'));
  assert.equal(host.attached, true);
  host.dispose(); // 正常 done 触发的 dispose 不能代替 show 确认真正关闭。
  assert.equal(host.attached, false);
  assert.equal(view.read(), undefined);
  assert.equal(host.doneCalls, 1);
  assert.deepEqual(await runAsk(createHost(host.surface), questions), busy);
  assert.equal(tracker.settled, false);
  host.close();
  assertSubmitted(await result);
  assert.equal(getEventListeners(abort.signal, 'abort').length, 0);
});

test('A09 已 Abort 不展示；注册时发现的 Abort 也原样拒绝且不占用 surface', async () => {
  const host = createHost();
  const reason = new Error('打开前中断');
  const abort = new AbortController();
  abort.abort(reason);
  await assert.rejects(runAsk(host, questions, abort.signal), sameReason(reason));
  assert.equal(host.presented, false);
  const duringRegistration = new AbortController();
  const signal = duringRegistration.signal;
  const addEventListener = signal.addEventListener.bind(signal);
  signal.addEventListener = (...args) => { duringRegistration.abort(reason); addEventListener(...args); };
  await assert.rejects(runAsk(host, questions, signal), sameReason(reason));
  assert.equal(host.presented, false);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
  const next = runAsk(host, questions);
  host.mount().dispatch(cancel);
  host.close();
  assert.deepEqual(await next, cancelled);
});

test('A09 pending factory 取得 done 后只关闭一次，不接受输入并等待宿主确认', async () => {
  const host = createHost();
  const abort = new AbortController();
  const result = runAsk(host, questions, abort.signal);
  const tracker = trackSettlement(result);
  const reason = new Error('等待 factory 时中断');
  abort.abort(reason);
  assert.deepEqual(await runAsk(createHost(host.surface), questions), busy);
  assert.equal(tracker.settled, false);
  assert.equal(host.doneCalls, 0);
  assert.equal(host.mount(), undefined);
  assert.equal(host.doneCalls, 1);
  assert.deepEqual(await runAsk(createHost(host.surface), questions), busy);
  assert.equal(tracker.settled, false);
  const rejected = assert.rejects(result, sameReason(reason));
  host.close();
  await rejected;
});

test('A09 pending factory 在 Abort 后拒绝可直接清理，并忽略晚到的 factory', async () => {
  const host = createHost();
  const abort = new AbortController();
  const reason = new Error('等待时 Abort');
  const result = runAsk(host, questions, abort.signal);
  const rejected = assert.rejects(result, sameReason(reason));
  abort.abort(reason);
  host.reject(new Error('宿主未安装组件'));
  await rejected;
  assert.equal(getEventListeners(abort.signal, 'abort').length, 0);
  const next = createHost(host.surface);
  const reopened = runAsk(next, questions);
  assert.equal(host.mount(), undefined);
  assert.equal(host.doneCalls, 0);
  next.mount().dispatch(enter);
  next.close();
  assertSubmitted(await reopened);
});

test('A09 提交前复核已可见的 Abort，即使控制器监听器还没运行', async () => {
  const host = createHost();
  const abort = new AbortController();
  const reason = new Error('提交竞态');
  let view;
  abort.signal.addEventListener('abort', () => view.dispatch(enter), { once: true });
  const result = runAsk(host, questions, abort.signal);
  view = host.mount();
  const rejected = assert.rejects(result, sameReason(reason));
  abort.abort(reason);
  assert.equal(host.doneCalls, 1);
  host.close();
  await rejected;
});

test('A09 编辑态和 Review 态 Abort 不交付草稿，关闭确认前仍占用 surface', async () => {
  for (const phase of ['editing', 'review']) {
    const host = createHost();
    const abort = new AbortController();
    const reason = new Error(`Abort: ${phase}`);
    const form = phase === 'editing' ? textQuestions : [...questions, { ...questions[0], id: 'second' }];
    const result = runAsk(host, form, abort.signal);
    const view = host.mount();
    view.dispatch(enter);
    if (phase === 'editing') {
      view.dispatch({ type: 'insert', text: '未提交草稿' });
      assert.equal(view.read().editing.text, '未提交草稿');
    } else {
      view.dispatch(enter);
      assert.equal(view.read().activeQuestion, 'review');
    }
    assert.equal(recoverAskSurface(host.surface), false);
    const rejected = assert.rejects(result, sameReason(reason));
    abort.abort(reason);
    assert.equal(view.read(), undefined);
    assert.equal(host.doneCalls, 1);
    assert.equal(recoverAskSurface(host.surface), false);
    assert.deepEqual(await runAsk(createHost(host.surface), form), busy);
    host.closeInline();
    await rejected;
    assert.deepEqual(getEventListeners(abort.signal, 'abort'), []);
    const next = createHost(host.surface);
    const reopened = runAsk(next, questions);
    next.mount().dispatch(enter);
    next.close();
    assertSubmitted(await reopened);
  }
});

test('A09 宿主正因 Abort 移除组件时保留 reason，且不用 done 恢复旧界面', async () => {
  const host = createHost();
  const abort = new AbortController();
  const reason = new Error('宿主因 Abort 移除视图');
  abort.signal.addEventListener('abort', () => host.dispose(), { once: true });
  const result = runAsk(host, questions, abort.signal);
  host.mount();
  const rejected = assert.rejects(result, sameReason(reason));
  abort.abort(reason);
  await rejected;
  assert.equal(host.doneCalls, 0);
  assert.equal(host.attached, false);
  const next = createHost(host.surface);
  const reopened = runAsk(next, questions);
  next.mount().dispatch(enter);
  next.close();
  host.reject(reason);
  assertSubmitted(await reopened);
});

test('A11/A12 主动 dispose 独立结算；旧 Promise 拒绝或 resolve 不干扰新 lease', async () => {
  for (const late of ['resolve', 'reject']) {
    const host = createHost();
    const abort = new AbortController();
    const result = runAsk(host, questions, abort.signal);
    const view = host.mount();
    host.dispose();
    assert.deepEqual(await result, cancelled); // 原 show Promise 此时仍未结算。
    assert.equal(host.doneCalls, 0);
    assert.equal(view.read(), undefined);
    assert.equal(getEventListeners(abort.signal, 'abort').length, 0);
    const nextHost = createHost(host.surface);
    const next = runAsk(nextHost, questions);
    nextHost.mount().dispatch(enter);
    if (late === 'resolve') host.close();
    else host.reject(new Error('旧宿主晚到的拒绝'));
    view.dispatch(enter);
    view.fail();
    view.dispose();
    abort.abort();
    assert.deepEqual(await runAsk(createHost(host.surface), questions), busy);
    assert.equal(host.doneCalls, 0);
    nextHost.close();
    assertSubmitted(await next);
  }
});

test('A11 shutdown 可终止尚未挂载和编辑中的问答，不把退出当成编辑取消', async () => {
  for (const mountFirst of [false, true]) {
    const host = createHost();
    const result = runAsk(host, textQuestions);
    if (mountFirst) host.mount().dispatch(enter); // 进入编辑。
    shutdownAskSurface(host.surface);
    shutdownAskSurface(host.surface);
    if (!mountFirst) assert.equal(host.mount(), undefined);
    assert.equal(host.doneCalls, 1);
    assert.deepEqual(await runAsk(createHost(host.surface), questions), busy);
    host.close();
    assert.deepEqual(await result, cancelled);
  }
});

test('A12 show 在 factory 前 throw/reject 可释放；晚到 factory 不得操作宿主', async () => {
  const reason = new Error('宿主在打开前出错');
  const surface = {};
  assert.deepEqual(await runAsk({ surface, show() { throw reason; } }, questions), hostError);
  const host = createHost(surface);
  const result = runAsk(host, questions);
  host.reject(reason);
  assert.deepEqual(await result, hostError);
  const nextHost = createHost(surface);
  const next = runAsk(nextHost, questions);
  assert.equal(host.mount(), undefined);
  assert.equal(host.doneCalls, 0);
  nextHost.mount();
  nextHost.resolve(); // 宿主确认关闭，无 dispose 或显式答案。
  assert.deepEqual(await next, cancelled);
});

test('A12 factory 后 throw/reject 或 done throw 都隔离 surface，须由宿主明确恢复', async () => {
  for (const mode of ['factory-throw', 'close-reject', 'done-throw']) {
    const reason = new Error('无法确认宿主已关闭');
    const host = createHost({}, { onDone: () => { if (mode === 'done-throw') throw reason; } });
    const actualHost = mode === 'factory-throw' ? {
      surface: host.surface,
      show(factory) { host.show(factory); host.mount(); throw reason; },
    } : host;
    const result = runAsk(actualHost, questions);
    if (mode !== 'factory-throw') host.mount().dispatch(enter);
    if (mode === 'close-reject') { host.dispose(); host.reject(reason); }
    assert.deepEqual(await result, hostError);
    assert.deepEqual(await runAsk(createHost(host.surface), questions), unavailable);
    host.close(); // 晚到关闭确认不自动解除隔离。
    assert.deepEqual(await runAsk(createHost(host.surface), questions), unavailable);
    assert.equal(recoverAskSurface(host.surface), true);
    const next = createHost(host.surface);
    const reopened = runAsk(next, questions);
    assert.equal(recoverAskSurface(host.surface), false);
    assert.deepEqual(await runAsk(createHost(host.surface), questions), busy);
    next.mount().dispatch(enter);
    next.close();
    assertSubmitted(await reopened);
  }
});

test('A09/A12 Abort 保留原始 reason，关闭失败仍隔离 surface', async () => {
  const host = createHost();
  const abort = new AbortController();
  const reason = new Error('用户中断');
  const result = runAsk(host, questions, abort.signal);
  const rejected = assert.rejects(result, sameReason(reason));
  host.mount();
  abort.abort(reason);
  host.reject(new Error('关闭失败'));
  await rejected;
  assert.deepEqual(await runAsk(createHost(host.surface), questions), unavailable);
  assert.equal(getEventListeners(abort.signal, 'abort').length, 0);
  assert.equal(recoverAskSurface(host.surface), true);
});

test('A12 非终态改变只请求一次渲染；渲染和组件异常走同一关闭路径', async () => {
  const host = createHost();
  const result = runAsk(host, questions);
  const view = host.mount();
  const before = view.read();
  view.dispatch({ type: 'move', direction: 'up' });
  assert.equal(view.read(), before);
  assert.equal(host.renders, 0);
  view.dispatch({ type: 'move', direction: 'down' });
  assert.notEqual(view.read(), before);
  assert.equal(host.renders, 1);
  view.fail();
  view.fail();
  view.dispatch(enter);
  assert.equal(host.renders, 1);
  assert.equal(host.doneCalls, 1);
  host.close();
  assert.deepEqual(await result, uiError);

  const broken = createHost(host.surface, { onRender() { throw new Error('重绘失败'); } });
  const failure = runAsk(broken, textQuestions);
  broken.mount().dispatch(enter);
  assert.equal(broken.doneCalls, 1);
  broken.close();
  assert.deepEqual(await failure, uiError);
});

test('A20 混合执行 1008 次终止，清除 listener、视图状态和 lease', async () => {
  const surface = {};
  for (let i = 0; i < 1008; i++) {
    const host = createHost(surface);
    const abort = new AbortController();
    const reason = new Error('压力测试');
    const result = runAsk(host, questions, abort.signal);
    let view;
    switch (i % 8) {
      case 0:
        view = host.mount();
        view.dispatch(enter);
        host.close();
        assertSubmitted(await result);
        break;
      case 1:
        view = host.mount();
        view.dispatch(cancel);
        host.close();
        assert.deepEqual(await result, cancelled);
        break;
      case 2: {
        const rejected = assert.rejects(result, sameReason(reason));
        abort.abort(reason);
        assert.equal(host.mount(), undefined);
        host.close();
        await rejected;
        break;
      }
      case 3:
        view = host.mount();
        host.dispose();
        assert.deepEqual(await result, cancelled);
        host.reject(reason);
        break;
      case 4:
        host.reject(reason);
        assert.deepEqual(await result, hostError);
        break;
      case 5:
        view = host.mount();
        view.fail();
        host.close();
        assert.deepEqual(await result, uiError);
        break;
      case 6:
        view = host.mount();
        shutdownAskSurface(surface);
        host.close();
        assert.deepEqual(await result, cancelled);
        break;
      case 7:
        view = host.mount();
        view.dispatch(enter);
        host.reject(reason);
        assert.deepEqual(await result, hostError);
        host.dispose();
        assert.equal(recoverAskSurface(surface), true);
        break;
    }
    assert.equal(host.attached, false);
    assert.equal(view?.read(), undefined);
    assert.equal(getEventListeners(abort.signal, 'abort').length, 0);
  }
});
