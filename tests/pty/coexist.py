"""A18 real extensions; only fixed faux prompts, Escape refusals, and loopback review exit."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import errno
import fcntl
import io
import json
import os
from pathlib import Path
import platform
import pty
import re
import select
import shutil
import struct
import subprocess
import tempfile
import termios
import time
from urllib.parse import unquote, urlsplit
from urllib.request import ProxyHandler, Request, build_opener

import pyte


HERE = Path(__file__).resolve().parent
ROWS, COLS = 32, 100
PACKAGES = {
    'pi-prompt': '0.3.0',
    'pi-session-todo': '0.1.2',
    'pi-tool-ui': '1.2.6',
    'pi-approval-gate': '0.2.0',
    'pi-annotate': '0.3.3',
    'pi-ask': '0.1.0',
    'pi-ui': '0.10.0',
}
PLAN = '# T12 isolated plan\n\nRead this fixed text, then exit without approving.\n'
QUESTION = 'T12_CHOOSE_COLOR'
GATE = 'Dangerous command'
SYNC_END = b'\x1b[?2026l'
CASES = {'gate-only': ('gate',), 'ask-first': ('ask', 'gate'), 'gate-first': ('gate', 'ask')}


class Terminal:
    def __init__(self, fd, process):
        self.fd = fd
        self.process = process
        self.output = bytearray()
        self.frame_end = 0
        self.screen = pyte.Screen(COLS, ROWS)
        self.stream = pyte.ByteStream(self.screen)
        self.inputs = []
        self.frames = io.StringIO()

    def read(self, timeout):
        if not select.select([self.fd], [], [], timeout)[0]:
            return True
        try:
            chunk = os.read(self.fd, 65536)
        except OSError as error:
            if error.errno != errno.EIO:  # Linux PTY EOF
                raise
            return False
        self.output.extend(chunk)
        end = self.output.rfind(SYNC_END, self.frame_end)
        if end != -1:
            end += len(SYNC_END)
            self.stream.feed(bytes(self.output[self.frame_end:end]))
            self.frame_end = end
        return bool(chunk)

    def wait(self, label, matches):
        deadline = time.monotonic() + 5
        while not matches():
            if time.monotonic() >= deadline or not self.read(0.05):
                raise AssertionError((label, self.process.poll(), self.screen.display))

    def raw(self, marker):
        encoded = marker.encode()
        self.wait(marker, lambda: self.output.find(encoded) >= 0)

    def frame(self, label, *markers, absent=()):
        def visible():
            image = '\n'.join(self.screen.display)
            return all(marker in image for marker in markers) and not any(marker in image for marker in absent)

        self.wait(label, visible)
        print(f'== {label} @ stdout byte {self.frame_end} ==', file=self.frames)
        for index, row in enumerate(self.screen.display, start=1):
            print(f'{index:02d} {row.rstrip()}', file=self.frames)
        return tuple(self.screen.display)

    def send(self, label, data):
        self.inputs.append({'label': label, 'after_stdout_bytes': len(self.output), 'input_hex': data.hex()})
        os.write(self.fd, data)


def review_request(opener, origin, endpoint, token=None):
    request = Request(origin + endpoint)
    if token is not None:
        request.data = b'{}'
        request.add_header('Origin', origin)
        request.add_header('X-Session-Token', token)
        request.add_header('Content-Type', 'application/json')
    with opener.open(request, timeout=2) as response:
        assert response.status == 200
        return response.read()


def interact(terminal, root, evidence):
    def prompt(text):
        terminal.send(text, text.encode() + b'\r')

    def request(endpoint, token=None):
        # Terminal writes may block Pi's event loop until the PTY is drained.
        with ThreadPoolExecutor(max_workers=1) as executor:
            response = executor.submit(review_request, opener, origin, endpoint, token)
            terminal.wait(endpoint, response.done)
            return response.result()

    terminal.raw('T12_READY')
    prompt('seed-fixture')
    seeded = terminal.frame('seeded cards, editor and TODO', 'T12_SEEDED', 'T12 HUD task', 'Faux Model',
                            '╭─ Read · card.txt', '╭─ Write · card.txt', 'T12 fixed file content')
    editor_row = next(index for index, row in enumerate(seeded) if 'Faux Model' in row)
    hud_row = next(index for index, row in enumerate(seeded) if 'T12 HUD task' in row)
    prompt('/coexist-review')
    url_file = root / 'review.url'
    terminal.wait('annotation fallback launch', lambda: url_file.exists() and url_file.stat().st_size > 0)
    origin = url_file.read_text().strip()
    assert re.fullmatch(r'http://127\.0\.0\.1:[0-9]{1,5}', origin), origin
    opener = build_opener(ProxyHandler({}))
    html = request('/').decode()
    token = json.loads(re.search(r'const ANNOTATE_DATA = (\{[^\n]+\});', html)[1])['sessionToken']
    plan_bytes = request('/api/plan')
    plan = json.loads(plan_bytes)
    assert plan['plan'] == PLAN, plan
    assert plan['workflowReview'] == dict(requestId='coexist-review', generation='1', stage='plan', revision=1), plan
    (evidence / 'review-plan.json').write_bytes(plan_bytes)

    for case, dialogs in CASES.items():
        prompt(case)
        for dialog in dialogs:
            if dialog == 'ask':
                terminal.frame(f'{case}: real ask', QUESTION, 'Amber', 'Blue', 'Esc cancel', 'T12 HUD task', absent=(GATE,))
                terminal.send('cancel ask', b'\x1b')
            else:
                terminal.frame(f'{case}: real gate', GATE, 'Deny', 'always-ask mode', 'gate-executed', absent=(QUESTION,))
                terminal.send('deny bash', b'\x1b')
        terminal.frame(f'{case}: denied without execution', f'T12_BATCH_DONE_{case}', 'T12 HUD task', 'Faux Model',
                       '│ Blocked by approval gate (deny); command was not executed.', '├─ Output', absent=(GATE, QUESTION))
        assert not (root / 'gate-executed').exists(), case
        prompt(f'editor-restored-{case}')
        restored = terminal.frame(f'{case}: returned to original editor', f'T12_EDITOR_CONFIRMED_editor-restored-{case}',
                                  'T12 HUD task', 'Faux Model', absent=(GATE, QUESTION))
        assert 'Faux Model' in restored[editor_row], restored
        assert restored[hud_row] == seeded[hud_row], restored

    assert json.loads(request('/api/health')) == {'ok': True}
    exit_bytes = request('/api/exit', token)
    assert json.loads(exit_bytes) == {'ok': True}, exit_bytes
    (evidence / 'review-exit.json').write_bytes(exit_bytes)
    trace = root / 'events.jsonl'
    terminal.wait('annotation exit event', lambda: '"event":"review-decision"' in trace.read_text())
    prompt('/quit')
    deadline = time.monotonic() + 5
    while terminal.process.poll() is None and terminal.read(0.05):
        assert time.monotonic() < deadline, 'Pi did not exit after /quit'
    assert terminal.process.wait(timeout=1) == 0


def verify_events(events):
    ready, = (event for event in events if event['event'] == 'ready')
    assert ready['promptEditor'] is True
    providers = {tool['name']: tool['sourceInfo']['path'].split('/node_modules/@jackice/')[-1] for tool in ready['tools']}
    assert providers == {'ask': 'pi-ask/dist/index.js', 'bash': 'pi-approval-gate/index.ts', 'session_todo': 'pi-session-todo/index.ts'}, providers
    commands = {cmd['name']: cmd['sourceInfo']['path'].split('/node_modules/@jackice/')[-1] for cmd in ready['commands']}
    assert commands == {
        'annotate': 'pi-annotate/index.ts', 'annotate-last': 'pi-annotate/index.ts', 'prompt-ui': 'pi-prompt/index.ts',
        'session-todo': 'pi-session-todo/index.ts', 'tool-ui-migrate': 'pi-tool-ui/dist/index.js',
    }, commands
    assert not any(event['event'] == 'unexpected-prompt' for event in events)
    prompts = [event for event in events if event['event'] == 'prompt']
    assert [event['text'] for event in prompts] == ['seed-fixture', *(text for case in CASES for text in (case, f'editor-restored-{case}'))]
    assert all(event['promptEditorRestored'] for event in prompts), prompts
    seed = [event for event in events if event['event'] == 'result' and event['toolName'] in ('session_todo', 'write', 'read')]
    assert [event['toolName'] for event in seed] == ['session_todo', 'write', 'read'] and all(not r['isError'] for r in seed), seed
    assert seed[-1]['content'] == [{'type': 'text', 'text': 'T12 fixed file content\n'}], seed[-1]

    for case, dialogs in CASES.items():
        flow = [event for event in events if event.get('toolCallId', '').startswith(case + '-')]
        tools = ['bash' if dialog == 'gate' else dialog for dialog in dialogs]
        assert [(event['event'], event['toolName']) for event in flow] == [
            (event, tool) for tool in tools for event in ('start', 'result')
        ], flow
        results = flow[1::2]
        for result in results:
            if result['toolName'] == 'ask':
                assert result['content'] == [{'type': 'text', 'text': '{"status":"cancelled"}'}] and not result['isError'], result
            else:
                assert result['isError'] and result['content'] == [
                    {'type': 'text', 'text': 'Blocked by approval gate (deny); command was not executed.'}
                ], result
    reviews = [(event['event'], event['value']) for event in events if event['event'].startswith('review-')]
    assert reviews == [(name, dict(protocolVersion=1, requestId='coexist-review', generation='1', **extra)) for name, extra in [
        ('review-ack', {'status': 'launched'}), ('review-ready', {}), ('review-decision', {'action': 'exit'}),
    ]], reviews


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('install', type=Path, help='npm installation directory containing node_modules')
    parser.add_argument('evidence', type=Path, help='empty output directory')
    args = parser.parse_args()
    install = args.install.resolve()
    evidence = args.evidence.resolve()
    evidence.mkdir(parents=True, exist_ok=True)
    assert not any(evidence.iterdir()), evidence

    pi = shutil.which('pi')
    assert pi and subprocess.check_output([pi, '--version'], text=True).strip() == '1.7.0', pi
    pi = Path(pi).resolve()
    lock = json.loads((install / 'package-lock.json').read_text())['packages']
    entries = []
    for name, version in PACKAGES.items():
        directory = install / 'node_modules' / '@jackice' / name
        package = json.loads((directory / 'package.json').read_text())
        assert package['version'] == version, package
        for entry in package.get('pi', {}).get('extensions', []):
            entries.extend(['-e', str(directory / entry)])
    assert len(entries) == 12, entries
    node = shutil.which('node')
    ui_entry = subprocess.check_output([
        node, '--experimental-import-meta-resolve', '--input-type=module', '-e',
        'console.log(import.meta.resolve("@jackice/pi-ui", import.meta.resolve("@jackice/pi-ask")))',
    ], cwd=install, text=True).strip()
    assert (install / 'node_modules/@jackice/pi-ui/dist/index.js').samefile(unquote(urlsplit(ui_entry).path)), ui_entry

    with tempfile.TemporaryDirectory(prefix='pi-ask-t12-') as work:
        root = Path(work).resolve()
        home, agent, bin_dir = (root / name for name in ('home', 'agent', 'bin'))
        for directory in (home, agent, bin_dir):
            directory.mkdir()
        for opener in ('open', 'xdg-open'):
            shim = bin_dir / opener
            shim.write_text('#!/bin/sh\n[ "$#" -eq 1 ] || exit 2\ncase "$1" in\n'
                            'http://127.0.0.1:*) printf "%s\\n" "$1" > review.url ;;\n*) exit 2 ;;\nesac\n')
            shim.chmod(0o700)
        settings = {
            'approvalGate': {'mode': 'always-ask'},
            'toolUi': {'enabled': True, 'tools': {name: {'enabled': True, 'layout': 'omp'} for name in ('bash', 'write', 'read')}},
        }
        (agent / 'settings.json').write_text(json.dumps(settings))
        (root / 'review.md').write_text(PLAN)
        env = {
            'HOME': str(home), 'TERM': 'xterm-256color', 'PI_TELEMETRY': '0', 'PI_CODING_AGENT_DIR': str(agent),
            'PATH': os.pathsep.join([str(bin_dir), str(Path(node).parent), os.defpath]),
            'npm_config_prefix': str(home), 'XDG_CONFIG_HOME': str(home / '.config'),
        }
        command = [str(pi), '--offline', '--no-approve', '--no-mcp', '-nc', '-ne', '-ns', '-np', '--no-themes',
                   '--agent-dir', str(agent), '--no-session', *entries, '-e', str(HERE / 'coexist-provider.ts'), '--model', 'faux']
        (evidence / 'install.json').write_text(json.dumps({
            'pi': '1.7.0', 'node': subprocess.check_output([node, '--version'], text=True).strip(),
            'platform': platform.platform(), 'rows': ROWS, 'columns': COLS, 'argv': command, 'env': env,
            'ask_ui_entry': ui_entry, 'installed': {key: val for key, val in lock.items() if key},
            'settings': settings,
        }, indent=2) + '\n')
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', ROWS, COLS, 0, 0))
        with subprocess.Popen(command, cwd=root, env=env, stdin=slave, stdout=slave, stderr=slave) as process:
            os.close(slave)
            terminal = Terminal(master, process)
            try:
                interact(terminal, root, evidence)
            finally:
                if process.poll() is None:
                    process.kill()
                process.wait(timeout=5)
                while terminal.read(0.05):
                    if not select.select([master], [], [], 0)[0]:
                        break
                os.close(master)
                (evidence / 'terminal.ansi').write_bytes(terminal.output)
                (evidence / 'inputs.json').write_text(json.dumps(terminal.inputs, indent=2) + '\n')
                (evidence / 'frames.txt').write_text(terminal.frames.getvalue())
                if (root / 'events.jsonl').exists():
                    shutil.copyfile(root / 'events.jsonl', evidence / 'events.jsonl')
        assert not (root / 'gate-executed').exists()
        assert (root / 'card.txt').read_bytes() == b'T12 fixed file content\n'
    verify_events([json.loads(line) for line in (evidence / 'events.jsonl').read_text().splitlines()])
    print('A18 PTY: both tool orders cancelled/denied; no Bash execution; original editor restored; annotation exited.')


if __name__ == '__main__':
    main()
