"""Verify Ask coexists with Bash and Write cards and restores input focus."""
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


def run(entry, gate, evidence):
    with tempfile.TemporaryDirectory(prefix='ask-a18-') as home:
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            gate_args = ['-e', str(gate)] if gate else []
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-session', '-ne',
                             '-e', str(entry), *gate_args, '-e', str(HERE / 'a18-provider.ts'),
                             '--model', 'faux'])
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 100, 0, 0))
        output = bytearray()

        def wait(marker, timeout=12):
            deadline = time.monotonic() + timeout
            start = len(output)
            while marker not in output[start:]:
                remaining = deadline - time.monotonic()
                assert remaining > 0, (marker, re.sub(rb'\x1b\[[0-9;?]*[a-zA-Z]', b'', bytes(output[-4000:])).decode('utf-8', 'replace'))
                if select.select([fd], [], [], remaining)[0]:
                    chunk = os.read(fd, 65536)
                    assert chunk, (marker, bytes(output[-4000:]))
                    output.extend(chunk)

        try:
            wait(b'A18_READY')
            os.write(fd, b'layout\r')
            wait(b'A18_BASH')
            wait(b'a18.txt')
            wait(b'A18_QUESTION')
            os.write(fd, b'1\r')
            wait(b'A18_DONE')
            os.write(fd, b'focus\r')
            wait(b'A18_FOCUS_OK')
            screen = re.sub(rb'\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07', b'', bytes(output)).decode('utf-8', 'replace')
            assert 'A18_WRITE' in screen
            print('a18 cards coexist and focus restores: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)
            if evidence:
                (evidence / 'a18.ansi').write_bytes(bytes(output))
                (evidence / 'run.txt').write_text('a18 cards coexist and focus restores: PASS\n')


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    gate = Path(os.environ['PI_ASK_GATE_ENTRY']).resolve(strict=True) if os.environ.get('PI_ASK_GATE_ENTRY') else None
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    run(entry, gate, out)
