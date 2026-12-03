"""Verify a statically loaded existing ask keeps ownership in both load orders."""
import fcntl
import os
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


def run(order, entry):
    with tempfile.TemporaryDirectory(prefix=f'ask-dup-{order}-') as home:
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            order_args = [str(HERE / 'existing-ask.ts'), str(entry)] if order == 'existing-first' else [str(entry), str(HERE / 'existing-ask.ts')]
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-session', '-ne', '-e', str(HERE / 'duplicate-provider.ts'),
                             *sum((['-e', item] for item in order_args), []), '--model', 'faux'])
        output = bytearray()

        def wait(marker, after=0):
            deadline = time.monotonic() + 10
            while marker not in output[after:]:
                remaining = deadline - time.monotonic()
                assert remaining > 0, (order, marker, bytes(output[-3000:]))
                if select.select([fd], [], [], remaining)[0]:
                    chunk = os.read(fd, 65536)
                    assert chunk, (order, marker, bytes(output[-3000:]))
                    output.extend(chunk)

        try:
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 100, 0, 0))
            wait(b'ASK_DUP_READY')
            os.write(fd, b'probe\r')
            wait(b'ASK_DUP_OWNER_EXISTING')
            wait(b'ASK_DUP_DONE')
            assert b'Ask \xe2\x94\x80' not in output
            print(f'duplicate {order}: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    for order in ('candidate-first', 'existing-first'):
        run(order, entry)
