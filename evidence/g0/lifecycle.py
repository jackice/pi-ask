import fcntl
import json
import os
from pathlib import Path
import re
import pty
import select
import signal
import struct
import tempfile
import sys
import termios
import time


def run(agent, start, action, gate=None, prompt='probe', existing_first=None):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(agent)
        if prompt in ('shutdown', 'live-shutdown'):
            os.environ['G0_SHUTDOWN_MARKER'] = '1'
        if start == (40, 12):
            os.environ['G0_BOTTOM_WIDGET'] = '1'
        if prompt == 'streaming':
            os.environ['G0_STREAM_ARGS'] = '1'
        args = ['pi', '--agent-dir', agent, '--no-session', '-ne', '-e', str(probe), '--model', 'faux']
        if prompt in ('export', 'history', 'abort-export', 'abort-before-open'):
            args.remove('--no-session')
        if prompt == 'history':
            args.append('--continue')
        if existing_first is not None:
            existing = ['-e', str(probe.with_name('existing.ts'))]
            if existing_first:
                args[5:5] = existing
            else:
                args += existing
        if gate is not None:
            args += ['-e', str(gate)]
        os.execvp('pi', args)

    def resize(cols, rows):
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))

    output = bytearray()

    def wait(marker, after=0):
        deadline = time.monotonic() + 5
        while marker not in output[after:] and time.monotonic() < deadline:
            if select.select([fd], [], [], 0.1)[0]:
                output.extend(os.read(fd, 65536))
        assert marker in output[after:], repr(output[-2500:])

    try:
        resize(*start)
        wait(b'G0_READY' if existing_first is None else b'G0_READY_EXISTING')
        if prompt == 'history':
            wait(b'G0_RESULT_COMPACT fixture')
            assert b'G0_VIEW_fixture' not in output
            print('history restart: PASS', flush=True)
            return
        if prompt == 'reset':
            os.write(fd, b'/g0-reset\r')
            wait(b'G0_RESET_ACTIVE')
            os.write(fd, b'r')
            wait(b'G0_RESET_DISPOSED')
            os.write(fd, b'G0_RESET_EDITOR')
            wait(b'G0_RESET_EDITOR')
            print('public custom reset: PASS', flush=True)
            return
        os.write(fd, (prompt + '\r').encode())
        if existing_first is not None:
            wait(b'G0_EXISTING_EXECUTED_fixture')
            wait(b'G0_TURN_DONE')
            assert b'G0_VIEW_fixture' not in output
            print(f'existing-first={existing_first}: PASS', flush=True)
            return
        if prompt == 'nested':
            wait(b'G0_NESTED_BLOCKED')
            wait(b'G0_TURN_DONE')
            assert b'G0_VIEW_fixture' not in output
            print('nested: PASS', flush=True)
            return
        if prompt == 'abort-before-open':
            wait(b'G0_PREOPEN_ABORT')
            os.write(fd, b'/export preopen.jsonl\r')
            wait(b'Session exported to:')
            assert b'G0_VIEW_' not in output and b'G0_DISPOSED' not in output
            entries = map(json.loads, (Path(agent) / 'preopen.jsonl').read_text().splitlines())
            result, = (entry['message'] for entry in entries if entry.get('message', {}).get('role') == 'toolResult')
            assert result['toolName'] == 'ask' and result['isError'] is True
            assert result['content'] == [{'type': 'text', 'text': 'This operation was aborted'}]
            print('abort-before-open: PASS', flush=True)
            return
        if prompt == 'gate-first':
            wait(b'Deny')
            assert b'G0_VIEW_fixture' not in output
            os.write(fd, b'\x1b')
        wait(f'G0_VIEW_fixture_{start[0]}x{start[1]}'.encode())
        assert b'G0_PRIVATE_PARTIAL' not in output
        assert b'G0_RESULT_' not in output
        if prompt == 'streaming':
            wait(b'G0_INCOMPLETE_ARGS_RENDERED')
            assert b'G0_STREAM_ARG_UNIQUE_51' not in output
        if prompt == 'live-shutdown':
            mark = len(output)
            os.kill(pid, signal.SIGTERM)
            wait(b'G0_SESSION_SHUTDOWN', mark)
            wait(b'G0_CUSTOM_SETTLED_', mark)
            assert b'G0_CUSTOM_SETTLED_shutdown' in output[mark:] or b'G0_CUSTOM_SETTLED_aborted' in output[mark:]
            print('live-shutdown: PASS', flush=True)
            return
        if action == 'cancelled':
            resize(20, 8)
            wait(b'G0_VIEW_fixture_20x8')
            mark = len(output)
            resize(*start)
            wait(f'G0_VIEW_fixture_{start[0]}x{start[1]}'.encode(), mark)
        if prompt == 'probe' and action == 'cancelled':
            for label in (b'G0_NAV', b'G0_CONTENT_FIRST', b'G0_CONTENT_LAST', b'G0_ERROR_SLOT', b'G0_FOOTER',
                          b'G0_WIDGET_FIRST', b'G0_WIDGET_LAST'):
                wait(label, mark)
            positions = {}
            for row, line in re.findall(rb'\x1b\[(\d+);1H([^\r\n]*?)(?=\x1b\[\d+;1H|$)', bytes(output[mark:])):
                for label in re.findall(rb'G0_(?:VIEW_fixture_40x12|NAV|CONTENT_FIRST|CONTENT_LAST|ERROR_SLOT|FOOTER|WIDGET_FIRST|WIDGET_LAST)', line):
                    positions[label] = int(row)
            rows = [positions[label] for label in (b'G0_VIEW_fixture_40x12', b'G0_NAV', b'G0_CONTENT_FIRST',
                                                    b'G0_CONTENT_LAST', b'G0_ERROR_SLOT', b'G0_FOOTER',
                                                    b'G0_WIDGET_FIRST', b'G0_WIDGET_LAST')]
            assert rows == list(range(rows[0], rows[0] + len(rows))) and rows[-1] <= 12, rows
            print(f'40x12 rows: {rows}', flush=True)
            for key in (b'\x1b[A', b'\x1b[B', b'\x1b[C', b'\x1b[D',
                        b'\t', b'\x1b[Z', b'\x1b[H', b'\x1b[F', b'\x7f', b'\x1b[3~',
                        b'\r', b'\x1b[13;5u', b' ', b'1', b'9', b'n', b'?'):
                mark = len(output)
                os.write(fd, key)
                wait(f'G0_KEY_{key.hex()}'.encode(), mark)
            for key in (b'\x1b[5~', b'\x1b[6~'):
                mark = len(output)
                os.write(fd, key + b'0')
                wait(b'G0_KEY_30 PREV_3f', mark)
                mark = len(output)
                os.write(fd, b'?')
                wait(b'G0_KEY_3f', mark)
            for key in (b'[', b']'):
                mark = len(output)
                os.write(fd, key)
                wait(f'G0_KEY_{key.hex()}'.encode(), mark)
            os.write(fd, '\x1b[200~x?n中文\n\x1b[201~'.encode())
            wait(b'G0_PASTE_ATOMIC')
        if prompt == 'shutdown':
            for command in (b'/reload', b'/new'):
                mark = len(output)
                os.write(fd, command + b'\r')
                wait(f'G0_KEY_0d PREV_{command[-1:].hex()}'.encode(), mark)
                assert b'Reloaded' not in output[mark:] and b'G0_DISPOSED' not in output[mark:]
        mark = len(output)
        os.write(fd, b'\x1b' if action == 'cancelled' else b'x')
        if prompt == 'ask-first':
            wait(b'Deny', mark)
            os.write(fd, b'\x1b')
        else:
            wait(b'G0_DISPOSED', mark)
            wait(f'G0_CLOSED_{action}'.encode(), mark)
        expected_editor = b'G0_EDITOR_RESTORED_AFTER_LATE' if action == 'aborted' else b'G0_EDITOR_RESTORED'
        wait(expected_editor, mark)
        if prompt == 'streaming':
            wait(b'G0_TURN_DONE')
            marker = b'G0_STREAM_ARG_UNIQUE_51'
            frames = output[mark:].split(b'\x1b[?2026l')
            assert marker in output[mark:] and all(frame.count(marker) <= 1 for frame in frames)
            positions = {}
            for row, line in re.findall(rb'\x1b\[(\d+);1H([^\r\n]*?)(?=\x1b\[\d+;1H|$)', bytes(output)):
                for label in (b'G0_ASK_CALL', b'G0_RESULT_COMPACT', marker):
                    if label in line:
                        positions[label] = int(row)
            assert positions[marker] == positions[b'G0_RESULT_COMPACT'] + 1, positions
            if os.environ.get('G0_SHORT_CALL'):
                assert positions[b'G0_ASK_CALL'] + 1 == positions[b'G0_RESULT_COMPACT'], positions
            else:
                assert b'G0_ASK_CALL' not in positions
            print(f'result cursor rows: {positions}', flush=True)
        if gate is not None:
            wait(b'command was not executed')
            wait(b'G0_TURN_DONE')
            assert not (Path(agent) / 'g0-executed').exists()
        if prompt == 'abort-export':
            os.write(fd, b'\x15/export abort.jsonl\r')
            wait(b'Session exported to:')
            entries = map(json.loads, (Path(agent) / 'abort.jsonl').read_text().splitlines())
            results = [entry['message'] for entry in entries if entry.get('message', {}).get('role') == 'toolResult']
            result, = results
            assert result['toolName'] == 'ask' and result['isError'] is True
            assert result['content'] == [{'type': 'text', 'text': 'This operation was aborted'}]
        if prompt == 'shutdown':
            os.write(fd, b'\x15/reload\r')
            wait(b'Reloaded')
            os.write(fd, b'/new\r')
            wait(b'New session started')
            mark = len(output)
            os.write(fd, b'/quit\r')
            wait(b'G0_SESSION_SHUTDOWN', mark)
        if prompt == 'export':
            wait(b'G0_RESULT_COMPACT', mark)
            assert b'G0_PRIVATE_PARTIAL' not in output
            wait(b'G0_TURN_DONE')
            mark = len(output)
            os.write(fd, b'\x0f')
            wait(b'G0_RESULT_EXPANDED', mark)
            os.write(fd, b'\x15/export g0.html\r')
            wait(b'Session exported to:')
            artifact = Path(agent) / 'g0.html'
            assert artifact.is_file()
            target = Path(os.environ['G0_EXPORT_ARTIFACT'])
            target.write_bytes(artifact.read_bytes())
        print(f'{prompt} {action} {start}: PASS', flush=True)
    finally:
        try:
            os.kill(pid, signal.SIGHUP)
        except ProcessLookupError:
            pass
        os.close(fd)
        os.waitpid(pid, 0)


probe = Path(__file__).resolve().with_suffix('.ts')
with tempfile.TemporaryDirectory(prefix='pi-ask-g0-') as agent:
    run(agent, (40, 12), 'cancelled')
    run(agent, (80, 24), 'aborted')
    run(agent, (80, 24), 'aborted', prompt='shutdown')
    if len(sys.argv) > 1:
        gate = Path(sys.argv[1]).resolve()
        (Path(agent) / 'settings.json').write_text(json.dumps({'approvalGate': {'mode': 'always-ask'}}))
        run(agent, (100, 24), 'cancelled', gate, 'ask-first')
        run(agent, (100, 24), 'cancelled', gate, 'gate-first')
    run(agent, (80, 24), None, prompt='nested')
    run(agent, (80, 24), None, existing_first=True)
    run(agent, (80, 24), None, existing_first=False)
    if 'G0_EXPORT_ARTIFACT' in os.environ:
        run(agent, (100, 24), 'cancelled', prompt='export')
        run(agent, (100, 24), None, prompt='history')
    run(agent, (80, 24), None, prompt='live-shutdown')
    run(agent, (80, 24), 'aborted', prompt='abort-export')
    run(agent, (80, 24), None, prompt='abort-before-open')
    run(agent, (100, 24), 'cancelled', prompt='streaming')
    run(agent, (100, 24), None, prompt='reset')
