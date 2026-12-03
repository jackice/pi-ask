import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [mode, install, output] = process.argv.slice(2);
assert(['layout', 'gc'].includes(mode) && install && output, 'Usage: perf-component.mjs layout|gc INSTALL OUTPUT');
const candidate = resolve(install, 'node_modules/@jackice');
// The installed candidate is selected by the caller, not linked to the repository source.
const ask = file => import(pathToFileURL(resolve(candidate, `pi-ask/dist/${file}.js`)));
const { createAskHost } = await ask('host');
const { runAsk, recoverAskSurface } = await ask('controller');
const { validateAskParams } = await ask('schema');
const { encodeSubmitted } = await ask('result');
const { AskResultView, plainTheme } = await import(pathToFileURL(resolve(install, 'node_modules/@jackice/pi-ui/dist/index.js')));
const theme = { fg: (_, text) => text, bold: text => text };
const keys = { matches: () => false };
const noRender = () => {};

function mount(surface, terminal, errorBefore = false) {
  const closed = Promise.withResolvers();
  let component;
  let done = 0;
  const host = createAskHost({ ui: { custom(factory) {
    if (errorBefore) throw new Error('synthetic host failure before mounting');
    component = factory({ terminal, requestRender: noRender }, theme, keys, () => {
      done++;
      component?.dispose();
      closed.resolve();
    });
    component.focused = true;
    return closed.promise;
  } } }, surface);
  return { host, closed, get component() { return component; }, get done() { return done; } };
}

function phrase(word, limit) {
  return (word + ' ').repeat(Math.floor(limit / Buffer.byteLength(word + ' '))).trimEnd();
}

function questionnaire(word, extreme) {
  const count = extreme ? 8 : 3;
  let params, validated;
  for (let description = 480; description > 0; description--) {
    params = { questions: Array.from({ length: count }, (_, i) => ({
      id: `q${i}`, type: 'multi', question: phrase(word, extreme ? 600 : 24),
      options: Array.from({ length: extreme ? 8 : 4 }, (_, j) => ({
        label: `${word} ${i + 1}.${j + 1}`, description: phrase(word, extreme ? description : 30),
      })),
    })) };
    validated = validateAskParams(params);
    if (validated.ok) break;
    assert.equal(validated.code, 'params_too_large');
  }
  assert(validated.ok);
  const bytes = Buffer.byteLength(JSON.stringify(params));
  if (extreme) assert(bytes >= 31 * 1024);
  return { questions: validated.questions, bytes };
}

function measure(results, name, limit, bytes, prepare, render) {
  const samples = [];
  for (let i = 0; i < 1100; i++) {
    prepare(i);
    const before = performance.now();
    render();
    const elapsed = performance.now() - before;
    if (i >= 100) samples.push(elapsed);
  }
  summarize(results, name, limit, bytes, samples);
}

function summarize(results, name, limit, bytes, samples) {
  const p95 = samples.slice().sort((a, b) => a - b)[Math.ceil(.95 * samples.length) - 1];
  results.push({ name, bytes, limit, p95, samples });
}

async function layout() {
  const results = [];
  for (const [locale, word] of [['en', 'Answer'], ['zh', '问答']]) {
    for (const [columns, rows, extreme] of [[80, 24, false], [120, 40, false], [40, 12, true], [80, 24, true]]) {
      const { questions, bytes } = questionnaire(word, extreme);
      const shape = `${locale}/${extreme ? 'extreme' : 'common'}/${columns}x${rows}`;
      let session, run;
      const firstFrames = [];
      const terminal = { columns, rows };
      for (let i = 0; i < 1100; i++) {
        session = mount({}, terminal);
        const before = performance.now();
        run = runAsk(session.host, questions);
        const frame = session.component.render(columns);
        const elapsed = performance.now() - before;
        assert(frame.length > 0);
        session.component.handleInput('\x1b');
        assert.equal((await run).status, 'cancelled');
        if (i >= 100) firstFrames.push(elapsed);
      }
      summarize(results, `B03/${shape}`, 10, bytes, firstFrames);
      session = mount({}, terminal);
      run = runAsk(session.host, questions);
      assert(session.component.render(columns).length > 0);
      measure(results, `B04/${shape}/focus`, extreme ? 10 : 2, bytes,
        i => session.component.handleInput(i % 2 ? '\x1b[A' : '\x1b[B'), () => session.component.render(columns));
      measure(results, `B04/${shape}/selection`, extreme ? 10 : 2, bytes,
        () => session.component.handleInput(' '), () => session.component.render(columns));
      session.component.handleInput(String(questions[0].options.length + 1));
      const text = phrase(word, extreme ? 2000 : 48);
      session.component.handleInput(`\x1b[200~${text}\x1b[201~`);
      measure(results, `B04/${shape}/edit`, extreme ? 10 : 2, Buffer.byteLength(text),
        i => session.component.handleInput(i % 2 ? '\x7f' : 'x'), () => session.component.render(columns));
      if (extreme) {
        measure(results, `B04/${shape}/resize`, 10, Buffer.byteLength(text),
          i => { terminal.columns = i % 2 ? columns : columns + 1; session.component.invalidate(); },
          () => session.component.render(terminal.columns));
      }
      session.component.handleInput('\x1b');
      session.component.handleInput('\x1b');
      assert.equal((await run).status, 'cancelled');
    }
    const { questions } = questionnaire(word, true);
    let notes, encoded;
    for (let noteBytes = 512; noteBytes > 0; noteBytes--) {
      notes = questions.map(q => q.options.map((_, option) => ({ option, text: phrase(word, noteBytes) })));
      encoded = encodeSubmitted(questions, notes.map(questionNotes => ({
        selected: questionNotes.map(note => note.option), notes: questionNotes,
      })));
      if (encoded) break;
    }
    const bytes = Buffer.byteLength(encoded.content[0].text);
    assert(bytes >= 31 * 1024);
    const history = questions.map((q, i) => ({ id: q.id, question: q.question,
      answers: q.options.map(({ label }, j) => ({ kind: 'option', text: label, note: notes[i][j].text })),
    }));
    for (const width of [0, 1, 2, 40, 80]) for (const expanded of [false, true]) {
      const view = new AskResultView(plainTheme(), { status: 'submitted', questions: history, expanded, framed: true });
      for (const cold of [true, false]) {
        measure(results, `B04/${locale}/history-extreme/${width}/${expanded}/${cold ? 'cold' : 'warm'}`, 10, bytes,
          () => { if (cold) view.invalidate(); }, () => view.render(width));
      }
    }
  }
  return { node: process.version, samples: results, pass: !results.some(({ p95, limit }) => p95 > limit) };
}

async function stress() {
  assert.equal(typeof global.gc, 'function', 'Run with node --expose-gc --unhandled-rejections=strict');
  const { questions } = questionnaire('Which option?', false);
  const [question] = questions;
  const single = [{ ...question, type: 'single' }];
  const surface = {};
  const terminal = { columns: 80, rows: 24 };
  const reasons = ['submitted', 'cancelled', 'aborted', 'disposed', 'host_error_before', 'host_error_after'];
  const error = new Error('synthetic host failure');
  const counts = Object.fromEntries(reasons.map(reason => [reason, 0]));
  let operations = 0;

  async function interact(reason) {
    const session = mount(surface, terminal, reason === 'host_error_before');
    const abort = new AbortController();
    const run = runAsk(session.host, single, abort.signal);
    let cleanup;
    if (reason === 'aborted') cleanup = assert.rejects(run, thrown => thrown === error);
    const { component } = session;
    assert.equal(Boolean(component), reason !== 'host_error_before');
    if (component) {
      assert(component.render(80).length > 0);
      if (reason !== 'submitted') {
        component.handleInput('5');
        component.handleInput('\x1b[200~待归档👨‍👩‍👧‍👦\x1b[201~');
        assert(component.render(80).some(line => line.includes('待归档')));
      }
      switch (reason) {
        case 'submitted': component.handleInput('\r'); break;
        case 'cancelled': component.handleInput('\x1b'); component.handleInput('\x1b'); break;
        case 'aborted': abort.abort(error); break;
        case 'disposed': component.dispose(); session.closed.resolve(); break;
        case 'host_error_after': session.closed.reject(error); break;
      }
    }
    if (cleanup) {
      await cleanup;
    } else {
      assert.equal((await run).status, reason.startsWith('host_error') ? 'failed' : reason === 'disposed' ? 'cancelled' : reason);
    }
    if (reason === 'host_error_after') {
      component.dispose();
      assert(recoverAskSurface(surface));
    }
    assert.equal(session.done, Number(reason === 'submitted' || reason === 'cancelled' || reason === 'aborted'));
    assert.equal(getEventListeners(abort.signal, 'abort').length, 0);
    assert.equal(component?.render(80).length ?? 0, 0);
    if (reason !== 'host_error_after') assert.equal(recoverAskSurface(surface), false);
  }

  async function heap() {
    await setImmediate();
    global.gc();
    await setImmediate();
    global.gc();
    return process.memoryUsage().heapUsed;
  }

  for (let i = 0; i < 300; i++) await interact(reasons[i % reasons.length]);
  const baseline = await heap();
  const batches = [];
  for (let batch = 0; batch < 10; batch++) {
    for (let i = 0; i < 100; i++) {
      const reason = reasons[operations++ % reasons.length];
      await interact(reason);
      counts[reason]++;
    }
    batches.push({ completed: operations, abort_listeners: 0, active_views: 0, retained_lease: 0, heap_used: await heap() });
  }
  // The reused surface opening again catches a remaining lease in the final measured interaction.
  await interact('submitted');
  const delta = batches.at(-1).heap_used - baseline;
  const lastFive = batches.slice(-5);
  const differences = lastFive.slice(1).map(({ heap_used }, i) => heap_used - lastFive[i].heap_used);
  return { node: process.version, warmup: 300, baseline, batches, counts, delta,
    last_five_differences: differences, pass: delta <= 2 * 1024 * 1024 && differences.some(value => value <= 0) };
}

const result = await (mode === 'layout' ? layout() : stress());
writeFileSync(output, JSON.stringify(result) + '\n');
console.log(mode === 'layout' ? { fixtures: result.samples.length,
  failed: result.samples.filter(sample => sample.p95 > sample.limit).map(({ name, p95 }) => [name, p95]) } : result);
if (!result.pass) process.exitCode = 1;
