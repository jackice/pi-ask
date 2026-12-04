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


FIXTURE = Path(__file__).resolve().with_suffix('.ts')


def check(case):
    with tempfile.TemporaryDirectory(prefix='pi-ask-t06-') as home:
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            os.environ['TERM'] = 'xterm-256color'
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-session', '-ne', '-e', str(FIXTURE), '--model', 'faux'])
        transcript = bytearray()

        def wait_for(marker, after=0):
            deadline = time.monotonic() + 15
            while marker not in transcript[after:]:
                remaining = deadline - time.monotonic()
                assert remaining > 0, (marker, bytes(transcript[-2000:]))
                if select.select([fd], [], [], remaining)[0]:
                    chunk = os.read(fd, 65536)
                    assert chunk, (marker, bytes(transcript[-2000:]))
                    transcript.extend(chunk)

        try:
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 100, 0, 0))
            wait_for(b'T06_READY')
            if case == 'factory-abort':
                after = len(transcript)
                os.write(fd, b'factory-abort\r')
                outcome = b'T06_ABORT_SIGNAL'
            else:
                prompt = {'host-dispose': '/qa-reset', 'submit': 'submit'}.get(case, 'fixture')
                os.write(fd, (prompt + '\r').encode())
                wait_for(b'T06_ACTIVE')
                after = len(transcript)
                key, outcome = {
                    'cancel': (b'\x1b', b'T06_RESULT_cancelled'),
                    'submit': (b's', b'T06_RESULT_submitted'),
                    'abort': (b'x', b'T06_ABORT_SIGNAL'),
                    'host-dispose': (b'r', b'T06_RESET_cancelled'),
                }[case]
                os.write(fd, key)
            wait_for(outcome, after)
            if case != 'host-dispose':
                wait_for(b'T06_EDITOR_RESTORED', after)
                wait_for(b'T06_DONE_CALLED', after)
            if case in ('cancel', 'submit'):
                wait_for(b'T06_TURN_DONE', after)
            if case == 'host-dispose':
                wait_for(b'T06_NEW_SESSION_READY', after)
            os.write(fd, b'\x15/qa-check\r')
            wait_for(b'T06_EDITOR_INPUT_OK', after)
            if case == 'host-dispose':
                assert b'T06_DONE_CALLED' not in transcript[after:]
            if case == 'factory-abort':
                assert b'T06_ACTIVE' not in transcript[after:]
            print(f'{case}: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)


if __name__ == '__main__':
    for scenario in ('submit', 'cancel', 'abort', 'factory-abort', 'host-dispose'):
        check(scenario)
