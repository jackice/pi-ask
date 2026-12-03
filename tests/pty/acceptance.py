"""Drive the installed candidate through fixed keyboard-only product scenarios."""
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


def paste(text: str) -> bytes:
    return f'\x1b[200~{text}\x1b[201~'.encode()


DOWN = b'\x1b[B'
CTRL_ENTER = b'\x1b[13;5u'
ESC = b'\x1b'

# (op, argument): wait marker, send bytes, assert marker absent after mark, run a shell-free check.
STEPS = {
    'single': [('ASK_ACCEPT_SINGLE', b'\r')],
    'multi': [('ASK_ACCEPT_MULTI', b' ' + DOWN + b' ' + b'\r')],
    'other': [('ASK_ACCEPT_OTHER', DOWN + DOWN + b'\r'), ('Done', paste('自定义') + b'\r'), ('Submit', b'\r')],
    'note': [('ASK_ACCEPT_NOTE', b' n'), ('Done', paste('备注') + b'\r'), ('Submit', b'\r')],
    'text': [('ASK_ACCEPT_TEXT', b'\r'), ('Done', paste('兼容旧数据👨‍👩‍👧‍👦\n继续') + CTRL_ENTER), ('Submit', b'\r')],
    'discuss': [('ASK_ACCEPT_DISCUSS', b'?'), ('Done', paste('讨论内容') + CTRL_ENTER), ('Send Discuss', b'\r')],
    'three': [('ASK_ACCEPT_THREE_1', b'\r'), ('ASK_ACCEPT_THREE_2', b' ' + DOWN + b' ' + b'\r'),
              ('ASK_ACCEPT_THREE_3', b'\r'), ('Done', paste('完成') + CTRL_ENTER + b'\r'),
              ('Review', b'\t\t\t\r')],
}


def run(case, entry, evidence):
    with tempfile.TemporaryDirectory(prefix=f'ask-accept-{case}-') as home:
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-session', '-ne', '-e', str(entry),
                             '-e', str(HERE / 'acceptance-provider.ts'), '--model', 'faux'])
        output = bytearray()

        def wait_for(marker, after=0, timeout=8):
            deadline = time.monotonic() + timeout
            while marker not in output[after:]:
                remaining = deadline - time.monotonic()
                assert remaining > 0, (case, marker, bytes(output[-3000:]))
                if select.select([fd], [], [], remaining)[0]:
                    chunk = os.read(fd, 65536)
                    assert chunk, (case, marker, bytes(output[-3000:]))
                    output.extend(chunk)

        def wait_exit(timeout=8):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                if select.select([fd], [], [], 0.05)[0]:
                    try:
                        chunk = os.read(fd, 65536)
                    except OSError:
                        chunk = b''
                    if not chunk:
                        break
                    output.extend(chunk)
                else:
                    done, status = os.waitpid(pid, os.WNOHANG)
                    if done:
                        assert os.waitstatus_to_exitcode(status) == 0
                        return

        try:
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 100, 0, 0))
            wait_for(b'ASK_ACCEPT_READY')
            os.write(fd, (case + '\r').encode())
            for op, value in STEPS[case]:
                if op == 'wait':
                    wait_for(value.encode())
                elif op == 'send':
                    mark = len(output)
                    os.write(fd, value)
                    time.sleep(0.05)
                elif op == 'absent':
                    assert value.encode() not in output[mark:], (case, value, bytes(output[mark:][-2000:]))
            wait_for(f'ASK_ACCEPT_{case}_DONE'.encode())
            wait_for(f'ASK_ACCEPT_{case}_TURN_DONE'.encode())
            if evidence:
                (evidence / f'{case}.ansi').write_bytes(bytes(output))
            print(f'accept {case}: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            try:
                os.waitpid(pid, 0)
            except ChildProcessError:
                pass


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or STEPS:
        run(name, entry, out)
