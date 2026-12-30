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
    'single': [('wait', 'ASK_ACCEPT_SINGLE'), ('send', b'\r')],
    'multi': [('wait', 'ASK_ACCEPT_MULTI'), ('send', b' ' + DOWN + b' ' + b'\r')],
    'other': [('wait', 'ASK_ACCEPT_OTHER'), ('send', DOWN + DOWN + b'\r'), ('wait', 'Done'),
              ('send', paste('自定义') + b'\r'), ('wait', 'Submit'), ('send', b'\r')],
    'note': [('wait', 'ASK_ACCEPT_NOTE'), ('send', b' n'), ('wait', 'Done'),
             ('send', paste('备注') + b'\r'), ('wait', 'Submit'), ('send', b'\r')],
    'text': [('wait', 'ASK_ACCEPT_TEXT'), ('send', b'\r'), ('wait', 'Done'),
             ('send', paste('兼容旧数据👨‍👩‍👧‍👦\n继续') + CTRL_ENTER), ('wait', 'Submit'), ('send', b'\r')],
    'discuss': [('wait', 'ASK_ACCEPT_DISCUSS'), ('send', b'?'), ('wait', 'Done'),
                ('send', paste('讨论内容') + CTRL_ENTER), ('wait', 'Send Discuss'), ('send', b'\r')],
    'three': [('wait', 'ASK_ACCEPT_THREE_1'), ('send', b'\r'), ('wait', 'ASK_ACCEPT_THREE_2'),
              ('send', b' ' + DOWN + b' ' + b'\r'), ('wait', 'ASK_ACCEPT_THREE_3'), ('send', b'\r'),
             ('wait', 'Done'), ('send', paste('完成') + CTRL_ENTER + b'\r'), ('wait', 'Review'),
             ('send', b'\t\r')],
    'review-edit': [('wait', 'ASK_ACCEPT_REVIEW_EDIT_1'), ('send', b'\r'),
                    ('wait', 'ASK_ACCEPT_REVIEW_EDIT_2'), ('send', b'\r'),
                    ('wait', 'Review'), ('send', b'\r'),
                    ('wait_new', 'ASK_ACCEPT_REVIEW_EDIT_1'), ('send', DOWN), ('send', b'\r'),
                    ('wait_new', 'Review'), ('send', b'\t'), ('wait_new', 'Submit answers'), ('send', b'\r')],
    'review-missing': [('wait', 'ASK_ACCEPT_REVIEW_MISSING_1'), ('send', b'\r'),
                       ('wait', 'ASK_ACCEPT_REVIEW_MISSING_2'), ('send', b'\x1b[C'),
                       ('wait', 'ASK_ACCEPT_REVIEW_MISSING_3'), ('send', b'\r'),
                       ('wait', 'Review'), ('send', b'\t'), ('wait_new', 'Submit answers'), ('send', b'\r'),
                       ('wait', 'Answer this question first.'), ('send', b'2'), ('send', b'\r'),
                       ('wait_new', 'Review'), ('send', b'\t'), ('wait_new', 'Submit answers'), ('send', b'\r')],
    'unanswered': [('wait', 'ASK_ACCEPT_UNANSWERED'), ('send', b'\r'),
                   ('wait', 'Answer this question first.'), ('send', ESC)],
    'blanktext': [('wait', 'ASK_ACCEPT_BLANKTEXT'), ('send', b'\r'), ('wait', 'Done'),
                  ('send', CTRL_ENTER), ('wait', 'Enter a non-blank answer.'), ('send', ESC), ('send', ESC)],
    'badedit': [('wait', 'ASK_ACCEPT_BADEDIT'), ('send', b'\r'), ('wait', 'Done'),
                ('send', paste('safe')), ('send', paste('\u202eBAD')), ('wait', 'Text contains unsupported characters.'),
                ('absent', 'BAD'), ('send', ESC), ('send', ESC)],
    'cancel-edit': [('wait', 'ASK_ACCEPT_CANCELEDIT'), ('send', b'\r'), ('wait', 'Done'),
                    ('send', paste('draft')), ('send', ESC), ('send', ESC)],
    'cancel-review': [('wait', 'ASK_ACCEPT_REVIEW_1'), ('send', b'\r'), ('wait', 'ASK_ACCEPT_REVIEW_2'),
                      ('send', b'\r'), ('wait', 'Review'), ('send', ESC)],
    'reload-gate': [('wait', 'ASK_ACCEPT_RELOAD'), ('send', b'/reload'), ('send', b'\r')],
    'new-gate': [('wait', 'ASK_ACCEPT_NEW'), ('send', b'/new'), ('send', b'\r')],
    'quit-gate': [('wait', 'ASK_ACCEPT_QUIT'), ('send', b'/quit'), ('send', b'\r')],
    'keys': [('wait', 'ASK_ACCEPT_KEYS'), ('send', b'1'), ('send', b' '), ('send', b'2'), ('send', b'n'),
             ('wait', 'Done'), ('send', paste('note') + b'\r'), ('wait', 'Submit'), ('send', b'\r')],
    'paging': [('wait', 'DESC_END'), ('send', b'['), ('wait', 'DESC_01'), ('send', b']'),
               ('wait', 'DESC_END'), ('send', b'['), ('wait', 'DESC_01'), ('send', b'\r'), ('send', b'\r')],
    'resize': [('wait', 'ASK_ACCEPT_RESIZE'), ('send', b'\r'), ('wait', 'Done'), ('send', paste('draft')),
               ('resize', (20, 8)), ('wait', 'Resize'), ('resize', (100, 32)), ('wait', 'draft'),
               ('send', CTRL_ENTER), ('wait', 'Submit'), ('send', b'\r')],
    'unicode': [('wait', 'ASK_ACCEPT_UNICODE'), ('send', b'\r'), ('wait', 'Done'),
                ('send', paste('中文👨‍👩‍👧‍👦éX')), ('send', b'\x7f'),
                ('send', paste('✌️') + CTRL_ENTER), ('wait', 'Submit'), ('send', b'\r')],
}
POST = {'reload-gate': (b'/reload\r', 'Reloaded'), 'new-gate': (b'/new\r', 'New session started'), 'quit-gate': (b'/quit\r', None)}


def run(case, entry, evidence):
    with tempfile.TemporaryDirectory(prefix=f'ask-accept-{case}-') as home:
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-session', '-ne', '-e', str(entry),
                             '-e', str(HERE / 'acceptance-provider.ts'), '--model', 'faux'])
        output = bytearray()

        def wait_for(marker, after=0, timeout=15):
            deadline = time.monotonic() + timeout
            while marker not in output[after:]:
                remaining = deadline - time.monotonic()
                assert remaining > 0, (case, marker, bytes(output[-3000:]))
                if select.select([fd], [], [], remaining)[0]:
                    chunk = os.read(fd, 65536)
                    assert chunk, (case, marker, bytes(output[-3000:]))
                    output.extend(chunk)

        def wait_exit(timeout=15):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                if select.select([fd], [], [], 0.05)[0]:
                    try:
                        chunk = os.read(fd, 65536)
                    except OSError:
                        chunk = b''
                    if not chunk:
                        done, status = os.waitpid(pid, 0)
                        assert os.waitstatus_to_exitcode(status) == 0, bytes(output[-2000:])
                        return
                    output.extend(chunk)
                else:
                    done, status = os.waitpid(pid, os.WNOHANG)
                    if done:
                        assert os.waitstatus_to_exitcode(status) == 0, bytes(output[-2000:])
                        return
            raise AssertionError((case, 'did not exit', bytes(output[-2000:])))

        try:
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 100, 0, 0))
            wait_for(b'ASK_ACCEPT_READY')
            os.write(fd, (case + '\r').encode())
            start = len(output)
            sent_at = start
            for op, value in STEPS[case]:
                if op == 'wait':
                    wait_for(value.encode())
                elif op == 'wait_new':
                    wait_for(value.encode(), sent_at)
                elif op == 'send':
                    mark = len(output)
                    sent_at = mark
                    os.write(fd, value)
                    time.sleep(0.05)
                elif op == 'absent':
                    assert value.encode() not in output[mark:], (case, value, bytes(output[mark:][-2000:]))
                elif op == 'resize':
                    columns, rows = value
                    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))
                    time.sleep(0.1)
            wait_for(f'ASK_ACCEPT_{case}_DONE'.encode())
            wait_for(f'ASK_ACCEPT_{case}_TURN_DONE'.encode())
            if case in POST:
                command, marker = POST[case]
                if case == 'reload-gate':
                    assert b'Reloaded' not in output[start:]
                elif case == 'new-gate':
                    assert b'New session started' not in output[start:]
                os.write(fd, command)
                if marker is None:
                    wait_exit()
                else:
                    wait_for(marker.encode())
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
