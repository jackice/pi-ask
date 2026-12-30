#!/bin/sh
node -e '
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(1);
let dir = process.env.PI_CODING_AGENT_DIR;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--agent-dir" && args[i + 1]) dir = args[i + 1];
  if (args[i].startsWith("--agent-dir=")) dir = args[i].slice(12);
}
if (dir) {
  const file = path.join(dir, "settings.json");
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  if (data.radiusIntroShown !== true) {
    data.radiusIntroShown = true;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  }
}
' -- "$@"
exec /Users/jackice/.bun/bin/pi "$@"
