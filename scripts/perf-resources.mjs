// NODE_OPTIONS preload for the PTY resource run; only public Node observer APIs are used.
import { createHook } from 'node:async_hooks';
import { writeSync } from 'node:fs';

const ownerPath = /[\\/]node_modules[\\/]@jackice[\\/](?:pi-ask|pi-ui)[\\/]/;
const relevant = /^(Timeout|Immediate|TCPSERVERWRAP|TCPWRAP|TLSWRAP|HTTPINCOMINGMESSAGE|HTTPCLIENTREQUEST|UDPWRAP|PROCESSWRAP|FSREQCALLBACK|FSREQPROMISE|FILEHANDLE)$/;
const created = { extension: {}, other: {} };
const active = new Map();

createHook({
  init(id, type, trigger) {
    if (!relevant.test(type)) return;
    const owner = active.get(trigger)?.owner === 'extension' || ownerPath.test(new Error().stack) ? 'extension' : 'other';
    created[owner][type] = (created[owner][type] ?? 0) + 1;
    active.set(id, { type, owner });
  },
  destroy(id) { active.delete(id); },
}).enable();

process.on('SIGUSR2', () => {
  const counts = { extension: {}, other: {} };
  for (const { type, owner } of active.values()) counts[owner][type] = (counts[owner][type] ?? 0) + 1;
  writeSync(2, `PERF_RESOURCES=${JSON.stringify({ active: counts, created, core: process.getActiveResourcesInfo() })}\n`);
});
