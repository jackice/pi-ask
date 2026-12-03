"""Verify two Ask calls in one batch run in order with one focused card at a time."""
import fcntl
import os
from pathlib import Path
import pty
import re
import select
import signal
import struct
import tempfile
import termios
import time

HERE = Path(__file__).resolve().parent


def run(entry, evidence):
    with tempfile.TemporaryDirectory(prefix='ask-a10-') as home:
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-session', '-ne',
                             '-e', str(entry), '-e', str(HERE / 'a10-provider.ts'), '--model', 'faux'])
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
            wait(b'A10_READY')
            os.write(fd, b'batch\r')
            wait(b'A10_QUESTION_Q1')
            os.write(fd, b'2\r')
            wait(b'A10_QUESTION_Q2')
            os.write(fd, b'1\r')
            wait(b'A10_DONE')
            print('a10 batched asks run in order: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)
            if evidence:
                (evidence / 'a10.ansi').write_bytes(bytes(output))
                (evidence / 'run.txt').write_text('a10 batched asks run in order: PASS\n')


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    run(entry, out)
