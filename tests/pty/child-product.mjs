import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(process.argv[2]);
const entry = resolve(process.argv[3]);
const fromRepo = pathToFileURL(join(repo, 'package.json')).href;
const { ModelRuntime } = await import(import.meta.resolve('@earendil-works/pi-coding-agent', fromRepo));
const { fauxAssistantMessage, fauxProvider, fauxToolCall, getDeclaredTools } = await import(
  import.meta.resolve('@earendil-works/pi-ai', fromRepo));
const { parseAgentMarkdown } = await import(pathToFileURL(join(repo, 'src/definitions/agents.ts')));
const { createSdkRunBackend } = await import(pathToFileURL(join(repo, 'src/runtime/sdk-backend.ts')));
const root = await mkdtemp(join(tmpdir(), 'ask-child-'));
try {
  const cwd = join(root, 'work');
  const agentDir = join(root, 'agent');
  await mkdir(cwd);
  await mkdir(agentDir);
  const runtime = await ModelRuntime.create({ allowModelNetwork: false, refreshOnCreate: false,
    modelsPath: null, authPath: join(agentDir, 'auth.json') });
  const faux = fauxProvider({ provider: 'faux-ask-child', api: 'faux', models: [{ id: 'faux-1', reasoning: false }] });
  runtime.registerNativeProvider(faux.provider);
  const model = runtime.getModel('faux-ask-child', 'faux-1');
  const base = parseAgentMarkdown('---\nname: probe\ndescription: Ask child\ntools: read\n---\nProbe.\n', '/agents/probe.md');
  const agent = { ...base, extensionPaths: [entry] };
  const tools = [];
  faux.setResponses([
    (context) => {
      tools.push(getDeclaredTools(context.messages).map((tool) => tool.name));
      return fauxAssistantMessage([fauxToolCall('ask', { questions: [] })], { stopReason: 'toolUse' });
    },
    (context) => {
      const result = context.messages.filter((message) => message.role === 'toolResult').at(-1);
      assert.equal(result?.isError, true);
      assert.match(result.content?.[0]?.text ?? '', /not found/i);
      return fauxAssistantMessage('ASK_CHILD_DONE');
    },
  ]);
  const sdk = createSdkRunBackend({ modelRuntime: runtime });
  sdk.register('ask-child', { model, thinkingLevel: 'off', cwd, isProjectTrusted: () => false }, agentDir);
  try {
    const handle = await sdk.backend.start({ runId: 'ask-child', attemptId: 'ask-child', agent,
      task: 'Probe.', cwd, mode: 'foreground' });
    const result = await handle.result;
    assert.equal(result.error, undefined);
    assert.equal(result.output, 'ASK_CHILD_DONE');
    assert.deepEqual(tools, [['read']]);
    console.log('child explicit product load: PASS');
  } finally {
    sdk.release('ask-child');
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
