"""Record real vendor token usage for the three B12 Ask shapes."""
import fcntl
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import struct
import tempfile
import termios
import time

HERE = Path(__file__).resolve().parent
MODEL = os.environ.get('PI_B12_MODEL', 'openai-codex/gpt-6-luna')
AGENT = Path(os.environ.get('PI_B12_AGENT_DIR', '/Users/jackice/.pi/agent'))
DOWN = b'\x1b[B'

SCENARIOS = {
    'single': {
        'prompt': ('Use the ask tool exactly once. Ask one single-select question with '
                   'id "db", question "B12_SINGLE", options Alpha, Beta, Gamma and recommended [0]. '
                   'Do not use any other tool. After the tool returns, reply exactly B12_DONE.'),
        'keys': [(0.0, b'\r')],
        'expected': {'db': {'selected': ['Alpha']}},
    },
    'three': {
        'prompt': ('Use the ask tool exactly once. Ask three single-select questions in one call: '
                   'ids q1 q2 q3, questions B12_THREE_1 B12_THREE_2 B12_THREE_3, each with four options '
                   'One, Two, Three, Four and recommended [0]. Do not use any other tool. '
                   'After the tool returns, reply exactly B12_DONE.'),
        'keys': [(0.0, b'\r'), (0.8, b'\r'), (1.6, b'\r'), (2.4, b'\t\t\t\r')],
        'expected': {'q1': {'selected': ['One']}, 'q2': {'selected': ['One']}, 'q3': {'selected': ['One']}},
    },
    'note': {
        'prompt': ('Use the ask tool exactly once. Ask one multi-select question with id tags, '
                   'question "B12_NOTE", options Alpha, Beta, Gamma. Do not use any other tool. '
                   'After the tool returns, reply exactly B12_DONE.'),
        'keys': [(0.0, b' ' + DOWN + b' '), (0.6, b'n'), (0.9, b'note\r'), (1.5, b'\r')],
        'expected': {'tags': {'selected': ['Alpha', 'Beta'], 'notes': [{'option': 'Beta', 'text': 'note'}]}},
    },
}


def pump(fd, output, seconds):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if select.select([fd], [], [], 0.1)[0]:
            try:
                output.extend(os.read(fd, 65536))
            except OSError:
                return


def records(session_file):
    rows = []
    for line in Path(session_file).read_text().splitlines():
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return rows


def tool_calls(rows):
    calls = []
    for record in rows:
        message = record.get('message') if isinstance(record, dict) else None
        if not isinstance(message, dict) or message.get('role') != 'assistant':
            continue
        for block in message.get('content') or []:
            if isinstance(block, dict) and block.get('type') == 'toolCall':
                calls.append(block)
    return calls


def tool_results(rows):
    return [r['message'] for r in rows
            if isinstance(r.get('message'), dict) and r['message'].get('role') == 'toolResult']


def usages(rows):
    out = []
    for record in rows:
        message = record.get('message') if isinstance(record, dict) else None
        if isinstance(message, dict) and message.get('role') == 'assistant' and isinstance(message.get('usage'), dict):
            item = message['usage']
            out.append({key: item.get(key) for key in ('input', 'output', 'cacheRead', 'cacheWrite')})
    return out


def run(case, entry, evidence):
    spec = SCENARIOS[case]
    with tempfile.TemporaryDirectory(prefix=f'ask-b12-{case}-') as home:
        sessions = Path(home) / 'sessions'
        sessions.mkdir()
        shutil.copy(AGENT / 'auth.json', Path(home) / 'auth.json')
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(home)
            os.execvp('pi', ['pi', '--agent-dir', home, '--no-context-files', '-ne',
                             '-e', str(entry), '-e', str(HERE / 'b12-ready.ts'), '--model', MODEL])
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
        output = bytearray()
        try:
            deadline = time.monotonic() + 30
            while b'B12_READY' not in output:
                assert time.monotonic() < deadline, (case, 'not ready')
                if select.select([fd], [], [], 0.3)[0]:
                    output.extend(os.read(fd, 65536))
            time.sleep(0.8)
            os.write(fd, (spec['prompt'] + '\r').encode())
            pump(fd, output, 40)
            sent = 0.0
            for delay, keys in spec['keys']:
                time.sleep(max(0.0, delay - sent))
                sent = delay
                os.write(fd, keys)
            pump(fd, output, 20)
        finally:
            try:
                os.kill(pid, signal.SIGHUP)
            except ProcessLookupError:
                pass
            os.close(fd)
            os.waitpid(pid, 0)

        files = sorted(sessions.rglob('*.jsonl'))
        if not files:
            import re
            Path('/tmp/b12-screen.txt').write_bytes(bytes(output))
        assert files, (case, 'no session file')
        rows = records(files[-1])
        calls = tool_calls(rows)
        names = [c.get('name') for c in calls]
        assert names == ['ask'], names
        results = [r for r in tool_results(rows) if r.get('toolName') == 'ask']
        assert results, (case, 'no ask result')
        args = calls[0].get('arguments')
        args = json.loads(args) if isinstance(args, str) else args
        text = results[0].get('content', [{}])[0].get('text', '')
        outcome = json.loads(text)
        assert outcome.get('status') == 'submitted', outcome
        assert outcome.get('answers') == spec['expected'], outcome
        assert results[0].get('isError') is not True
        models = sorted({(r['message'].get('provider'), r['message'].get('model')) for r in rows
                         if isinstance(r.get('message'), dict) and r['message'].get('role') == 'assistant'})
        asset = {'model': MODEL, 'response_models': models, 'call_names': names, 'arguments': args,
                 'result': results[0].get('content'), 'usage': usages(rows)}
        assert asset['usage'], (case, 'no usage')
        print(f"b12 {case}: PASS usage={json.dumps(asset['usage'])}", flush=True)
        if evidence:
            evidence.mkdir(parents=True, exist_ok=True)
            (evidence / f'{case}.json').write_text(json.dumps(asset, ensure_ascii=False, indent=1))
            (evidence / f'{case}.ansi').write_bytes(bytes(output))


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    for case in SCENARIOS:
        run(case, entry, out)
