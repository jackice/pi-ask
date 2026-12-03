"""Verify the interactive /resume picker restores the persisted Ask card."""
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


def spawn(home, entry, args):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(home)
        os.execvp('pi', ['pi', '--agent-dir', home, *args, '-ne', '-e', str(entry),
                         '-e', str(HERE / 'product-provider.ts'), '--model', 'faux'])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 100, 0, 0))
    return pid, fd


def drain(fd, output, timeout, stop_on):
    deadline = time.monotonic() + timeout
    while stop_on not in output:
        remaining = deadline - time.monotonic()
        assert remaining > 0, (stop_on, re.sub(rb'\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07', b'', bytes(output[-4000:])).decode('utf-8', 'replace'))
        if select.select([fd], [], [], remaining)[0]:
            chunk = os.read(fd, 65536)
            assert chunk, (stop_on, bytes(output[-4000:]))
            output.extend(chunk)


def stop(pid, fd):
    try:
        os.kill(pid, signal.SIGHUP)
    except ProcessLookupError:
        pass
    os.close(fd)
    try:
        os.waitpid(pid, 0)
    except ChildProcessError:
        pass


def run(entry, evidence):
    with tempfile.TemporaryDirectory(prefix='ask-resume-') as home:
        pid, fd = spawn(home, entry, [])
        output = bytearray()
        try:
            drain(fd, output, 10, b'ASK_E2E_READY')
            os.write(fd, b'submit\r')
            drain(fd, output, 10, b'ASK_E2E_DATABASE')
            os.write(fd, b'\x1b[B\r')
            drain(fd, output, 10, b'ASK_E2E_VERIFIED')
            deadline = time.monotonic() + 5
            while not [f for f in Path(home).rglob('*.jsonl') if f.stat().st_size]:
                assert time.monotonic() < deadline, 'session not persisted'
                time.sleep(0.1)
        finally:
            stop(pid, fd)

        pid, fd = spawn(home, entry, ['--resume'])
        resumed = bytearray()
        try:
            time.sleep(2.5)
            while select.select([fd], [], [], 0.1)[0]:
                chunk = os.read(fd, 65536)
                assert chunk
                resumed.extend(chunk)
            assert b'submit' in resumed, bytes(resumed[-3000:])
            os.write(fd, b'\r')
            drain(fd, resumed, 10, b'ASK_E2E_DATABASE')
            drain(fd, resumed, 10, b'PostgreSQL')
            print('resume picker: PASS', flush=True)
        finally:
            stop(pid, fd)
            if evidence:
                (evidence / 'resume.ansi').write_bytes(bytes(resumed))
                (evidence / 'run.txt').write_text('resume picker: PASS\n')


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    run(entry, out)
