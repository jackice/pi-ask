"""Check that Ask history cards keep outputPad; run with `uv run --with pyte==0.8.2`."""
import fcntl
import json
import os
from pathlib import Path
import pty
import select
import struct
import subprocess
import tempfile
import termios
import time

import pyte

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
provider = HERE / 'ask-pad-provider.ts'
outdir = REPO / 'docs/evidence/ecosystem-layout'


def capture(command, env, root, done, rows=60, cols=100):
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
    output = bytearray()
    try:
        with subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave, cwd=root, env=env) as process:
            os.close(slave)
            try:
                deadline = time.monotonic() + 20
                while done not in output and time.monotonic() < deadline:
                    if select.select([master], [], [], 0.2)[0]:
                        try:
                            output.extend(os.read(master, 65536))
                        except OSError:
                            break
                assert done in output, output[-4000:].decode(errors='replace')
            finally:
                if process.poll() is None:
                    process.kill()
                process.wait(timeout=5)
    finally:
        os.close(master)
    screen = pyte.Screen(cols, rows)
    pyte.Stream(screen).feed(output.decode(errors='replace'))
    return [line.rstrip() for line in screen.display]


pi = os.environ.get('PI_BIN') or 'pi'
version = subprocess.run([pi, '--version'], capture_output=True, text=True, check=True).stdout.strip()
expected = os.environ.get('PI_EXPECT_VERSION')
assert expected is None or version == expected, (version, expected)
for pad in (0, 1):
    with tempfile.TemporaryDirectory(prefix=f'ask-pad-{pad}-') as d:
        root = Path(d)
        agent = root / 'agent'
        agent.mkdir()
        (agent / 'settings.json').write_text(json.dumps({'outputPad': pad}))
        env = dict(PATH=os.environ['PATH'], HOME=str(root), TERM='xterm-256color',
                   PI_CODING_AGENT_DIR=str(agent), PI_TELEMETRY='0')
        lines = capture(
            [pi, '--offline', '--no-approve', '--no-mcp', '-nc', '--no-session', '-ne', '-e', str(provider),
             '--model', 'ask-pad/local', '--tools', 'ask-history', 'Run'],
            env, root, b'ASK_PAD_DONE',
        )
        lines = [line.replace(str(root), '<ROOT>') for line in lines]
        card = next(line for line in lines if '╭─ Ask' in line)
        leading = len(card) - len(card.lstrip(' '))
        assert leading == pad, (pad, leading, card)
        report = {'host': version, 'outputPad': pad, 'leading': leading, 'card': card}
        outdir.mkdir(parents=True, exist_ok=True)
        (outdir / f'ask-pad-{version}-p{pad}.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
        print(json.dumps({'pad': pad, 'leading': leading}, ensure_ascii=False))
print('ASK_PAD_PASS')
