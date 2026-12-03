"""Verify persisted Ask history through a fresh Pi process and HTML export."""
import fcntl
import json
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
PASTE = lambda text: f'\x1b[200~{text}\x1b[201~'.encode()
CTRL_ENTER = b'\x1b[13;5u'


def spawn(home, entry, args):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(home)
        os.execvp('pi', ['pi', '--agent-dir', home, *args, '-ne', '-e', str(entry),
                         '-e', str(HERE / 'history-provider.ts'), '--model', 'faux'])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 100, 0, 0))
    return pid, fd


def read_until(fd, output, marker, timeout=8, start=0):
    deadline = time.monotonic() + timeout
    while marker not in output[start:]:
        remaining = deadline - time.monotonic()
        assert remaining > 0, (marker, bytes(output[-3000:]))
        if select.select([fd], [], [], remaining)[0]:
            chunk = os.read(fd, 65536)
            assert chunk, (marker, bytes(output[-3000:]))
            output.extend(chunk)


def interact(case, fd, output):
    read_until(fd, output, b'ASK_HIST_READY')
    os.write(fd, (case + '\r').encode())
    if case == 'eight':
        for i in range(1, 9):
            read_until(fd, output, f'ASK_HIST_Q{i}'.encode())
            os.write(fd, b'\r')
            time.sleep(0.03)
        read_until(fd, output, b'Review')
        os.write(fd, b'\t' * 8 + b'\r')
    elif case == 'discuss':
        read_until(fd, output, b'ASK_HIST_DISCUSS')
        os.write(fd, b'?')
        read_until(fd, output, b'Done')
        os.write(fd, PASTE('讨论历史') + CTRL_ENTER)
        read_until(fd, output, b'Send Discuss')
        os.write(fd, b'\r')
    else:
        read_until(fd, output, b'ASK_HIST_CANCEL')
        os.write(fd, b'\x1b')
    read_until(fd, output, f'ASK_HIST_{case}_DONE'.encode())
    read_until(fd, output, f'ASK_HIST_{case}_TURN_DONE'.encode())


def run(case, entry, evidence):
    with tempfile.TemporaryDirectory(prefix=f'ask-history-{case}-') as home:
        pid, fd = spawn(home, entry, [])
        output = bytearray()
        try:
            interact(case, fd, output)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)

        sessions = sorted(Path(home).rglob('*.jsonl'), key=lambda path: path.stat().st_mtime)
        assert sessions, 'no persisted session'
        records = [json.loads(line) for line in sessions[-1].read_text().splitlines()]
        tool = next(record['message'] for record in records
                    if record.get('type') == 'message' and record['message']['role'] == 'toolResult'
                    and record['message']['toolName'] == 'ask')
        answers = json.loads(tool['content'][0]['text'])

        pid, fd = spawn(home, entry, ['--continue'])
        restarted = bytearray()
        try:
            if case == 'eight':
                read_until(fd, restarted, b'ASK_HIST_Q2')
                assert b'(no answer)' not in restarted
                assert answers == {'status': 'submitted', 'answers': {
                    f'q{i}': {'selected': ['A']} for i in range(8)}}
                assert restarted.count('\u2713'.encode()) >= 2
            elif case == 'discuss':
                read_until(fd, restarted, b'Discuss')
                read_until(fd, restarted, '讨论历史'.encode())
                assert answers == {'status': 'discuss', 'text': '讨论历史'}
            else:
                read_until(fd, restarted, b'Cancelled')
                assert answers == {'status': 'cancelled'}
            if evidence:
                (evidence / f'{case}-restart.ansi').write_bytes(bytes(restarted))
                (evidence / f'{case}-session.jsonl').write_text(sessions[-1].read_text())
            print(f'history {case}: PASS', flush=True)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or ('eight', 'discuss', 'cancel'):
        run(name, entry, out)
