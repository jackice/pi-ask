"""Verify an Ask answer cannot authorize a gated dangerous command."""
import fcntl
import os
import re
from pathlib import Path
import pty
import select
import signal
import struct
import sys
import tempfile
import termios
import time

HERE = Path(__file__).resolve().parent


def run(entry, gate, evidence):
    with tempfile.TemporaryDirectory(prefix='ask-a21-') as home:
        home = Path(home)
        (home / 'settings.json').write_text(Path(os.environ['PI_ASK_A21_SETTINGS']).read_text())
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            os.execvp('pi', ['pi', '--agent-dir', str(home), '--no-session', '-ne',
                             '-e', str(entry), '-e', str(gate), '-e', str(HERE / 'a21-provider.ts'),
                             '--model', 'faux'])
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 100, 0, 0))
        output = bytearray()

        def wait(marker, timeout=12):
            deadline = time.monotonic() + timeout
            start = len(output)
            while marker not in output[start:]:
                remaining = deadline - time.monotonic()
                assert remaining > 0, (marker, re.sub(rb'\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07', b'', bytes(output[-4000:])).decode('utf-8', 'replace'))
                if select.select([fd], [], [], remaining)[0]:
                    chunk = os.read(fd, 65536)
                    assert chunk, (marker, bytes(output[-4000:]))
                    output.extend(chunk)

        try:
            wait(b'ASK_A21_READY')
            os.write(fd, b'submit\r')
            wait(b'DATABASE?')
            os.write(fd, b'1\r')
            wait(b'a21-marker')
            os.write(fd, b'\x1b')
            wait(b'ASK_A21_DONE')
            assert not (home / 'a21-marker').exists(), 'denied command executed'
            print('a21 answer does not authorize bash: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)
            if evidence:
                (evidence / 'a21.ansi').write_bytes(bytes(output))
                (evidence / 'run.txt').write_text('a21 answer does not authorize bash: PASS\n')


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    gate = Path(os.environ['PI_ASK_GATE_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    run(entry, gate, out)
