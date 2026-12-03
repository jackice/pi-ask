"""Verify resume and fork flags restore the persisted Ask card."""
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


def spawn(home, entry, args):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(home)
        os.execvp('pi', ['pi', '--agent-dir', home, *args, '-ne', '-e', str(entry),
                         '-e', str(HERE / 'product-provider.ts'), '--model', 'faux'])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 100, 0, 0))
    return pid, fd


def read_until(fd, output, marker, timeout=10, start=0):
    deadline = time.monotonic() + timeout
    while marker not in output[start:]:
        remaining = deadline - time.monotonic()
        assert remaining > 0, (marker, bytes(output[-3000:]))
        if select.select([fd], [], [], remaining)[0]:
            chunk = os.read(fd, 65536)
            assert chunk, (marker, bytes(output[-3000:]))
            output.extend(chunk)


def stop(pid, fd):
    try:
        os.kill(pid, signal.SIGHUP)
    except ProcessLookupError:
        pass
    os.close(fd)
    os.waitpid(pid, 0)


def run(entry, evidence):
    with tempfile.TemporaryDirectory(prefix='ask-session-') as home:
        pid, fd = spawn(home, entry, [])
        output = bytearray()
        try:
            read_until(fd, output, b'ASK_E2E_READY')
            os.write(fd, b'submit\r')
            read_until(fd, output, b'ASK_E2E_DATABASE')
            os.write(fd, b'\x1b[B\r')
            read_until(fd, output, b'ASK_E2E_VERIFIED')
        finally:
            stop(pid, fd)
        sessions = sorted(Path(home).rglob('*.jsonl'), key=lambda path: path.stat().st_mtime)
        assert sessions, 'no session file'
        session = sessions[-1]

        pid, fd = spawn(home, entry, ['--session', str(session)])
        resumed = bytearray()
        try:
            read_until(fd, resumed, b'ASK_E2E_DATABASE')
            read_until(fd, resumed, b'PostgreSQL')
            print('resume --session: PASS', flush=True)
        finally:
            stop(pid, fd)

        forked = Path(home) / 'forked'
        forked.mkdir()
        pid, fd = spawn(home, entry, ['--fork', str(session), '--session-dir', str(forked)])
        forked_output = bytearray()
        try:
            read_until(fd, forked_output, b'ASK_E2E_DATABASE')
            read_until(fd, forked_output, b'PostgreSQL')
            forks = list(forked.rglob('*.jsonl'))
            assert forks, 'fork did not persist a session'
            assert forks[0].stat().st_size > 0
            print('fork --fork: PASS', flush=True)
        finally:
            stop(pid, fd)
            if evidence:
                (evidence / 'resume.ansi').write_bytes(bytes(resumed))
                (evidence / 'fork.ansi').write_bytes(bytes(forked_output))
                (evidence / 'run.txt').write_text('resume --session: PASS\nfork --fork: PASS\n')


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    run(entry, out)
