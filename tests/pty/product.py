import fcntl
import os
from pathlib import Path
import pty
import select
import signal
import struct
import tempfile
import termios
import time


HERE = Path(__file__).resolve().parent
DEFAULT_ENTRY = HERE.parent.parent / 'dist' / 'index.js'


def check(case, entry):
    with tempfile.TemporaryDirectory(prefix='pi-ask-product-') as home:
        launch(case, entry, home)
        if case == 'submit' and 'PI_ASK_EXPORT' in os.environ:
            launch('history', entry, home)


def launch(case, entry, home):
    persistent = case in ('submit', 'history') and 'PI_ASK_EXPORT' in os.environ
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(home)
        os.environ['TERM'] = 'xterm-256color'
        options = (['--continue'] if case == 'history' else []) if persistent else ['--no-session']
        os.execvp('pi', ['pi', '--agent-dir', home, *options, '-ne', '-e', str(entry),
                         '-e', str(HERE / 'product-provider.ts'), '--model', 'faux'])
    transcript = bytearray()

    def wait_for(marker, after=0):
        deadline = time.monotonic() + 15
        while marker not in transcript[after:]:
            remaining = deadline - time.monotonic()
            assert remaining > 0, (marker, bytes(transcript[-3000:]))
            if select.select([fd], [], [], remaining)[0]:
                chunk = os.read(fd, 65536)
                assert chunk, (marker, bytes(transcript[-3000:]))
                transcript.extend(chunk)

    def resize(rows, columns):
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))

    try:
        resize(8, 20) if case == 'small' else resize(24, 100)
        wait_for(b'ASK_E2E_READY')
        if case == 'history':
            wait_for(b'ASK_E2E_DATABASE')
            wait_for(b'PostgreSQL')
            print('actual ask history restart: PASS', flush=True)
            return
        os.write(fd, (case + '\r').encode())
        if case != 'small':
            wait_for(b'ASK_E2E_DATABASE')
            if case == 'submit':
                os.write(fd, b'\x1b[B\r')
            else:
                os.write(fd, b'\x1b')
        wait_for(b'ASK_E2E_VERIFIED')
        if persistent:
            mark = len(transcript)
            os.write(fd, b'/export ask.html\r')
            wait_for(b'Session exported to:', mark)
            Path(os.environ['PI_ASK_EXPORT']).write_bytes((Path(home) / 'ask.html').read_bytes())
        if case == 'small':
            assert b'ASK_E2E_DATABASE' not in transcript
        print(f'actual ask {case}: PASS', flush=True)
    finally:
        try:
            os.kill(pid, signal.SIGHUP)
        except ProcessLookupError:
            pass
        os.close(fd)
        os.waitpid(pid, 0)


if __name__ == '__main__':
    entry = Path(os.environ.get('PI_ASK_TEST_ENTRY', DEFAULT_ENTRY)).resolve()
    assert entry.is_file(), f'Build or install the candidate first: {entry}'
    for scenario in ('submit', 'cancel', 'small'):
        check(scenario, entry)
