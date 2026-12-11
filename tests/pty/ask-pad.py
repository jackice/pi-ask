import fcntl
import json
import os
from pathlib import Path
import pty
import struct
import subprocess
import tempfile
import termios

from coexist import Terminal
from wcwidth import wcswidth


pi = os.environ.get('PI_BIN') or 'pi'
version = subprocess.run([pi, '--version'], capture_output=True, text=True, check=True).stdout.strip()
expected = os.environ.get('PI_EXPECT_VERSION')
assert expected is None or version == expected, (version, expected)
repo = Path(__file__).resolve().parents[2]
provider = repo / 'tests/pty/ask-pad-provider.ts'
entry = Path(os.environ.get('PI_ASK_TEST_ENTRY', str(repo / 'dist/index.js'))).resolve()
ui_version = subprocess.run([
    'node', '--input-type=module', '-e',
    "import {createRequire} from 'node:module'; import {readFileSync} from 'node:fs'; "
    "import {dirname,resolve} from 'node:path'; "
    "const entry=createRequire(process.argv[1]).resolve('@jackice/pi-ui'); "
    "console.log(JSON.parse(readFileSync(resolve(dirname(entry),'../package.json'),'utf8')).version)",
    str(entry),
], capture_output=True, text=True, check=True).stdout.strip()
outdir = Path(os.environ.get('PI_ASK_PAD_EVIDENCE', str(repo / 'evidence' / 'ask-pad' / ui_version)))

for pad in (0, 1):
    with tempfile.TemporaryDirectory(prefix=f'ask-pad-{pad}-') as directory:
        root = Path(directory)
        agent = root / 'agent'
        agent.mkdir()
        (agent / 'settings.json').write_text(json.dumps({'outputPad': pad}))
        env = dict(PATH=os.environ['PATH'], HOME=str(root), TERM='xterm-256color',
                   PI_CODING_AGENT_DIR=str(agent), PI_TELEMETRY='0', PI_OFFLINE='1',
                   PI_ASK_TEST_ENTRY=str(entry))
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 60, 100, 0, 0))
        try:
            with subprocess.Popen([
                pi, '--offline', '--no-approve', '--no-mcp', '-nc', '--no-session', '-ne',
                '-e', str(provider), '--model', 'ask-pad/local', '--tools', 'ask-history', 'Run',
            ], cwd=root, env=env, stdin=slave, stdout=slave, stderr=slave) as process:
                os.close(slave)
                slave = None
                terminal = Terminal(master, process)
                terminal.screen.resize(lines=60, columns=100)
                try:
                    lines = terminal.frame('padding result', 'ASK_PAD_DONE', '╭─ Ask')
                    cards = [line for line in lines if '╭─ Ask' in line]
                    assert len(cards) == 1, cards
                    card = cards[0]
                    left, right = card.index('╭'), card.rindex('╮')
                    assert (left, right) == (pad, 99 - pad), (pad, left, right, card)
                    assert all(wcswidth(line) == 100 for line in lines), lines
                    report = {'host': version, 'ui': ui_version, 'outputPad': pad,
                              'left': left, 'right': right, 'card': card.rstrip()}
                    outdir.mkdir(parents=True, exist_ok=True)
                    (outdir / f'ask-pad-{version}-p{pad}.json').write_text(
                        json.dumps(report, ensure_ascii=False, indent=2) + '\n')
                    print(json.dumps(report, ensure_ascii=False), flush=True)
                finally:
                    if process.poll() is None:
                        process.kill()
                    process.wait(timeout=5)
        finally:
            if slave is not None:
                os.close(slave)
            os.close(master)

print('ASK_PAD_PASS')
