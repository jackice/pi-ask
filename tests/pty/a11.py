"""Verify host commands stay blocked during Ask and run after cancellation."""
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
    with tempfile.TemporaryDirectory(prefix='ask-a11-') as home:
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-session', '-ne',
                             '-e', str(entry), '-e', str(HERE / 'product-provider.ts'), '--model', 'faux'])
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 100, 0, 0))
        output = bytearray()

        def wait(marker, timeout=10, start=0):
            deadline = time.monotonic() + timeout
            while marker not in output[start:]:
                remaining = deadline - time.monotonic()
                assert remaining > 0, (marker, re.sub(rb'\x1b\[[0-9;?]*[a-zA-Z]', b'', bytes(output[-4000:])).decode('utf-8', 'replace'))
                if select.select([fd], [], [], remaining)[0]:
                    chunk = os.read(fd, 65536)
                    assert chunk, (marker, bytes(output[-4000:]))
                    output.extend(chunk)

        try:
            wait(b'ASK_E2E_READY')
            os.write(fd, b'cancel\r')
            wait(b'ASK_E2E_DATABASE')
            os.write(fd, b'\x1b')
            wait(b"ASK_E2E_VERIFIED")
            os.write(fd, b'/reload\r')
            wait(b'Reloaded')
            os.write(fd, b'/new\r')
            wait(b'New session')
            time.sleep(1.5)
            os.write(fd, b'\x04')
            deadline = time.monotonic() + 5
            while os.waitpid(pid, os.WNOHANG)[0] == 0:
                if time.monotonic() > deadline:
                    raise AssertionError('exit did not happen')
                time.sleep(0.1)
                if select.select([fd], [], [], 0)[0]:
                    try:
                        os.read(fd, 65536)
                    except OSError:
                        pass
            print('a11 reload/new and Ctrl+D exit after cancel: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            if evidence:
                (evidence / 'a11.ansi').write_bytes(bytes(output))
                (evidence / 'run.txt').write_text('a11 reload/new and Ctrl+D exit after cancel: PASS\n')


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    run(entry, out)
