import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = resolve(process.argv[2]);
const fromChild = pathToFileURL(join(repo, 'package.json')).href;
const { ModelRuntime } = await import(import.meta.resolve('@earendil-works/pi-coding-agent', fromChild));
const { fauxAssistantMessage, fauxProvider, fauxToolCall, getDeclaredTools } = await import(import.meta.resolve('@earendil-works/pi-ai', fromChild));
const { parseAgentMarkdown } = await import(pathToFileURL(join(repo, 'src/definitions/agents.ts')));
const { createSdkRunBackend } = await import(pathToFileURL(join(repo, 'src/runtime/sdk-backend.ts')));
const { startDetachedRun } = await import(pathToFileURL(join(repo, 'src/runtime/detached-backend.ts')));
const extension = fileURLToPath(new URL('./lifecycle.ts', import.meta.url));
const root = await mkdtemp(join(tmpdir(), 'pi-ask-child-'));
try {
  const cwd = join(root, 'work');
  const agentDir = join(root, 'agent');
  await mkdir(cwd);
  await mkdir(agentDir);
  const runtime = await ModelRuntime.create({ allowModelNetwork: false, refreshOnCreate: false,
    modelsPath: null, authPath: join(agentDir, 'auth.json') });
  const faux = fauxProvider({ provider: 'faux-g0-child', api: 'faux', models: [{ id: 'faux-1', reasoning: false }] });
  runtime.registerNativeProvider(faux.provider);
  const model = runtime.getModel('faux-g0-child', 'faux-1');
  assert.ok(model);
  const sdk = createSdkRunBackend({ modelRuntime: runtime });
  for (const explicit of [false, true]) {
    const runId = `g0-child-${explicit}`;
    const base = parseAgentMarkdown('---\nname: probe\ndescription: G0 child\ntools: read\n---\nReturn the fixture marker.\n', '/agents/probe.md');
    const agent = explicit ? { ...base, extensionPaths: [extension] } : base;
    const attempts = [];
    const toolDeclarations = [];
    faux.setResponses([
      (context) => {
        toolDeclarations.push(getDeclaredTools(context.messages).map((tool) => tool.name));
        return fauxAssistantMessage([fauxToolCall('ask', { name: 'fixture' })], { stopReason: 'toolUse' });
      },
      fauxAssistantMessage('G0_CHILD_SETTLED'),
    ]);
    sdk.register(runId, { model, thinkingLevel: 'off', cwd, isProjectTrusted: () => false }, agentDir);
    try {
      const handle = await sdk.backend.start({ runId, attemptId: runId, agent, task: 'Run child probe.', cwd, mode: 'foreground',
        onTool(name, phase, isError) { if (phase === 'end') attempts.push([name, isError]); } });
      const result = await handle.result;
      assert.equal(result.error, undefined);
      assert.equal(result.output, 'G0_CHILD_SETTLED');
      assert.deepEqual(attempts, [['ask', true]]);
      assert.deepEqual(toolDeclarations, [['read']]);
      console.log(`SDK child explicit=${explicit}: PASS`);
    } finally {
      sdk.release(runId);
    }
  }
  process.env.PI_SUBAGENTS_TEST_HOOKS = '1';
  process.env.PI_SUBAGENTS_TEST_PROVIDER_MODULE = fileURLToPath(new URL('./child-provider.mjs', import.meta.url));
  process.env.G0_CHILD_AI_URL = import.meta.resolve('@earendil-works/pi-ai', fromChild);
  for (const explicit of [false, true]) {
    const runId = `g0-detached-${explicit}`;
    const base = parseAgentMarkdown('---\nname: probe\ndescription: G0 child\ntools: read\n---\nReturn the fixture marker.\n', '/agents/probe.md');
    const agent = explicit ? { ...base, extensionPaths: [extension] } : base;
    const handle = await startDetachedRun({ runId, attemptId: runId, agent, task: 'Run child probe.', cwd, mode: 'background' },
      { model, thinkingLevel: 'off', cwd, isProjectTrusted: () => false }, agentDir, join(repo, 'src/runner/detached-runner.ts'));
    const deadline = new AbortController();
    const result = await Promise.race([
      handle.result,
      delay(8000, undefined, { signal: deadline.signal }).then(() => { throw new Error(`Timeout: ${runId}`); }),
    ]).finally(() => deadline.abort());
    assert.equal(result.error, undefined);
    assert.equal(result.output, 'G0_DETACHED_SETTLED');
    console.log(`detached child explicit=${explicit}: PASS`);
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
