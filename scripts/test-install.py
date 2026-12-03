"""T15: exact tarballs through Pi's project-local package command, then native replay."""
import argparse
import base64
from contextlib import contextmanager
import fcntl
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import pty
import shlex
import struct
import subprocess
import sys
import tarfile
import tempfile
import termios
import time
from threading import Thread
from urllib.parse import unquote, urlsplit

SCRIPTS = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(SCRIPTS.parent / 'tests' / 'pty'))
from coexist import COLS, ROWS, Terminal

ASK = '@jackice/pi-ask'
UI = '@jackice/pi-ui'
PROMPT = '@jackice/pi-prompt'
WIDTH = 'get-east-asian-width'
PAIRS = {
    (ASK, '0.1.0'): '44b950f1f9cde1346577361023ad21aaeb8e6d234b89d8e7fa491a8387f794bb',
    (UI, '0.10.0'): 'f42b627c8a6ea7e3e9c8201cd2b07e1a9b19efae61c998a62f0eb9788550775e',
    (UI, '0.9.0'): '31220a8cb3c3449ad6d8976d9fcda3848c13679dbb26a2c99e2652f3fac37064',
    (PROMPT, '0.3.0'): '62aaa2e915fd0328ecad6c848631fc39ebd75d9de4f6bc31ca3ff77b46777553',
    (WIDTH, '1.6.0'): '4451f58e2f5a4ef27ae8b4ba25b64be97d3a8413dc8614a4321a10d418eee6d7',
}
PI_SHA = 'e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774'
RESULT = '{"status":"submitted","answers":{"color":{"selected":["Blue"]}}}'


def dump(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


def load(path):
    return json.loads(path.read_text())


def artifacts(paths):
    packages = {}
    for path in paths:
        blob = path.read_bytes()
        with tarfile.open(path) as archive:
            manifest = json.load(archive.extractfile('package/package.json'))
            members = archive.getnames()
            maps = [json.load(archive.extractfile(name)) for name in members if name.endswith('.map')]
        key = manifest['name'], manifest['version']
        digest = hashlib.sha256(blob).hexdigest()
        assert digest == PAIRS[key] and key not in packages, (key, digest)
        if key in ((ASK, '0.1.0'), (UI, '0.10.0')):
            assert not any(field in manifest for field in ('peerDependencies', 'peerDependenciesMeta'))
            assert not any(name.startswith('@earendil-works/') for name in manifest.get('dependencies', {}))
            assert all(f'package/{file}' in members for file in ('README.md', 'LICENSE'))
            assert all(not item.get('sourcesContent') and not item.get('sourceRoot')
                       and all(not source.startswith(('/', 'file:', 'http:'))
                               for source in item['sources']) for item in maps)
        if key[0] == ASK:
            assert manifest['dependencies'] == {UI: '^0.10.0'}
            assert '@earendil-works/pi-tui' not in manifest.get('devDependencies', {})
            assert manifest['pi']['extensions'] == [manifest['main']] == ['./dist/index.js']
            assert f'package/{manifest["main"][2:]}' in members
        integrity = 'sha512-' + base64.b64encode(hashlib.sha512(blob).digest()).decode()
        packages[key] = (manifest, blob, {'sha256': digest, 'integrity': integrity, 'file': str(path.resolve()),
                                          'archive_members': len(members), 'source_maps': len(maps)})
    assert packages.keys() == PAIRS.keys(), packages.keys()
    return packages


@contextmanager
def registry(packages, requests):
    class Registry(BaseHTTPRequestHandler):
        def do_GET(self):
            path = unquote(urlsplit(self.path).path).lstrip('/')
            if '/-/' in path:
                name, version = path.split('/-/', 1)
                package = packages.get((name, version.removesuffix('.tgz')))
                if package:
                    self.send_body(package[1], 'application/octet-stream')
                    return
            else:
                versions = {version: manifest | {'dist': {'integrity': info['integrity'],
                            'tarball': f'{origin}/{name}/-/{version}.tgz'}}
                            for (name, version), (manifest, _, info) in packages.items() if name == path}
                if versions:
                    body = {'name': path, 'dist-tags': {'latest': sorted(versions)[-1]}, 'versions': versions}
                    self.send_body(json.dumps(body).encode(), 'application/json')
                    return
            self.send_error(404)

        def send_body(self, data, content_type):
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_request(self, code='-', size='-'):
            requests.append({'method': self.command, 'path': unquote(self.path), 'status': int(code)})

    with ThreadingHTTPServer(('127.0.0.1', 0), Registry) as server:
        origin = f'http://127.0.0.1:{server.server_port}'
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield origin
        finally:
            server.shutdown()
            thread.join()


@contextmanager
def launch(args, env, project, evidence, phase, ready='T15_READY'):
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', ROWS, COLS, 0, 0))
    try:
        try:
            process = subprocess.Popen(args, cwd=project, env=env, stdin=slave, stdout=slave,
                                       stderr=slave, start_new_session=True)
        finally:
            os.close(slave)
        terminal = Terminal(master, process)
        try:
            terminal.frame(f'{phase}: ready', ready)
            yield terminal
            send(terminal, '/quit')
            deadline = time.monotonic() + 5
            while process.poll() is None and terminal.read(0.05):
                assert time.monotonic() < deadline, 'Pi did not exit after /quit'
            assert process.wait(timeout=1) == 0
            while terminal.read(0.05):
                pass
        finally:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=3)
            (evidence / f'{phase}.ansi').write_bytes(terminal.output)
            (evidence / f'{phase}-frames.txt').write_text(terminal.frames.getvalue())
            dump(evidence / f'{phase}-process.json', {'cwd': str(project), 'argv': list(map(str, args)),
                                                      'exit': process.returncode, 'cols': COLS, 'rows': ROWS})
            dump(evidence / f'{phase}-inputs.json', terminal.inputs)
    finally:
        os.close(master)


def send(terminal, prompt):
    terminal.send(prompt, prompt.encode() + b'\r')


RESOLVE = '''
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const packages = process.argv.slice(1);
const entries = {};
for (const pkg of packages) {
  const manifestPath = `./node_modules/${pkg}/package.json`;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const consumer = pathToFileURL(`${process.cwd()}/node_modules/${pkg}/${manifest.main}`);
  const entry = import.meta.resolve('@jackice/pi-ui', consumer);
  const ui = JSON.parse(readFileSync(new URL('../package.json', entry), 'utf8'));
  entries[pkg] = { version: manifest.version, consumer: consumer.href, ui: { version: ui.version, entry } };
}
if (packages.includes('@jackice/pi-ask')) {
  for (const key of Object.keys(JSON.parse(readFileSync('./node_modules/@jackice/pi-ui/package.json')).exports)) {
    await import(key.replace(/^\\./, '@jackice/pi-ui'));
  }
  assert.equal(typeof (await import('@jackice/pi-ask')).default, 'function');
}
console.log(JSON.stringify(entries));
'''


def exercise(pi, work, origin, evidence, packages, commands):
    project = work / 'project'
    project.mkdir()
    (work / 'home').mkdir()
    agent = work / 'agent'
    sessions = work / 'sessions'
    env = {'PATH': os.environ['PATH'], 'HOME': str(work / 'home'), 'TMPDIR': str(work),
           'XDG_CONFIG_HOME': str(work / 'home' / '.config'), 'XDG_CACHE_HOME': str(work / 'home' / '.cache'),
           'TERM': 'xterm-256color', 'LC_ALL': 'en_US.UTF-8', 'PI_CODING_AGENT_DIR': str(agent),
           'PI_CODING_AGENT_SESSION_DIR': str(sessions), 'PI_OFFLINE': '1',
           'npm_config_cache': str(work / 'npm-cache'), 'npm_config_registry': origin,
           'npm_config_ignore_scripts': 'true', 'npm_config_audit': 'false', 'npm_config_fund': 'false',
           'npm_config_update_notifier': 'false', 'npm_config_prefix': str(work / 'home'),
           'npm_config_fetch_retries': '0', 'npm_config_fetch_timeout': '5000',
           'npm_config_userconfig': str(work / 'empty.npmrc'), 'npm_config_globalconfig': os.devnull}
    (work / 'empty.npmrc').touch()

    def run(*argv, cwd=project):
        proc = subprocess.run(argv, cwd=cwd, env=env, capture_output=True, text=True, timeout=15)
        commands.append({'cwd': str(cwd), 'command': shlex.join(map(str, argv)), 'exit': proc.returncode,
                         'stdout': proc.stdout, 'stderr': proc.stderr})
        proc.check_returncode()
        return proc.stdout

    assert run(pi, '--version').strip() == '1.7.0'
    run('node', '--version')
    run('npm', '--version')
    prefix = project / '.pi' / 'npm'
    manifest = prefix / 'package.json'
    settings = project / '.pi' / 'settings.json'
    ask_src = f'npm:{ASK}@0.1.0'
    prompt_src = f'npm:{PROMPT}@0.3.0'
    interactive = [pi, '--offline', '-a', '--no-mcp', '--no-builtin-tools', '--no-skills',
                   '--no-context-files', '--no-prompt-templates', '--model', 'faux',
                   '-e', SCRIPTS / 'install-provider.ts']

    def snapshot(phase, ui_version, has_ask=False):
        listed = run(pi, 'list', '-a')
        assert PROMPT in listed and (ASK in listed) == has_ask, listed
        cfg = load(settings)
        assert cfg['packages'] == ([prompt_src, ask_src] if has_ask else [prompt_src]), cfg
        lock = load(prefix / 'package-lock.json')
        expected = {(PROMPT, '0.3.0'), (UI, ui_version), (WIDTH, '1.6.0')}
        if has_ask:
            expected.add((ASK, '0.1.0'))
        found = set()
        for path, record in lock['packages'].items():
            if not path:
                continue
            assert path.startswith('node_modules/')
            key = path.removeprefix('node_modules/'), record['version']
            found.add(key)
            assert record['integrity'] == packages[key][2]['integrity'], (key, record)
            assert record['resolved'].startswith(origin + '/'), record
        assert found == expected and len(lock['packages']) == len(expected) + 1, found
        assert (prefix / 'node_modules' / ASK).exists() == has_ask
        assert not (prefix / 'node_modules' / '@earendil-works').exists()
        consumers = [PROMPT, ASK] if has_ask else [PROMPT]
        resolved = json.loads(run('node', '--experimental-import-meta-resolve', '--input-type=module', '-e',
                                  RESOLVE, *consumers, cwd=prefix))
        assert all(entry['ui']['version'] == ui_version for entry in resolved.values()), resolved
        assert len({entry['ui']['entry'] for entry in resolved.values()}) == 1, resolved
        dump(evidence / f'{phase}-dependencies.json', {'settings': cfg, 'resolution': resolved, 'lock': lock})

    run(pi, 'install', prompt_src, '-l', '-a')
    snapshot('baseline', '0.9.0')
    with launch([*interactive, '--no-session'], env, project, evidence, 'baseline') as terminal:
        send(terminal, 'baseline')
        terminal.frame('prior consumer still functioning', 'T15_BASELINE_OK')

    baseline_manifest = load(manifest)
    baseline_lock = (prefix / 'package-lock.json').read_bytes()
    dump(manifest, baseline_manifest | {'overrides': {PROMPT: {UI: '0.10.0'}}})
    run(pi, 'install', ask_src, '-l', '-a')
    snapshot('installed', '0.10.0', has_ask=True)
    with launch(interactive, env, project, evidence, 'installed') as terminal:
        send(terminal, 'submit')
        terminal.frame('officially installed Ask opens', 'T15_CHOOSE_COLOR', 'Blue')
        terminal.send('select Blue and submit', b'\x1b[B\r')
        terminal.frame('real tool result reached model', 'T15_SUBMIT_OK', 'Blue')
        history, = sessions.rglob('*.jsonl')
        saved_result = verify_history(history)
        run(pi, 'uninstall', ask_src, '-l', '-a')
        snapshot('removed', '0.10.0')
        send(terminal, '/reload')
        terminal.frame('host completed reload; native result without Ask renderer',
                       'Reloaded keybindings, extensions', RESULT)
        send(terminal, 'removed')
        terminal.frame('ask is no longer exposed; existing editor still works', 'T15_REMOVED_OK')

    dump(manifest, baseline_manifest)
    (prefix / 'package-lock.json').write_bytes(baseline_lock)
    run('npm', 'ci', '--prefix', prefix, '--legacy-peer-deps', '--no-audit', '--no-fund')
    snapshot('rollback', '0.9.0')
    with launch([*interactive, '--session', history], env, project, evidence, 'rollback', ready=RESULT) as terminal:
        send(terminal, 'rollback')
        terminal.frame('older UI works; ask remains absent', 'T15_ROLLBACK_OK')
    assert verify_history(history) == saved_result
    (evidence / 'session.jsonl').write_bytes(history.read_bytes())
    assert not (agent / 'npm').exists()
    if (agent / 'settings.json').exists():
        assert not load(agent / 'settings.json').get('packages')


def verify_history(history):
    records = [json.loads(line) for line in history.read_text().splitlines()]
    answer, = (record['message'] for record in records if record.get('type') == 'message'
               and record['message']['role'] == 'toolResult')
    assert answer['toolName'] == 'ask' and not answer['isError'], answer
    assert answer['content'] == [{'type': 'text', 'text': RESULT}], answer
    return answer


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pi', type=Path, help='locked Pi 1.7.0 executable')
    parser.add_argument('evidence', type=Path, help='new evidence directory')
    parser.add_argument('tarballs', type=Path, nargs=5, help='both final candidates plus prompt, prior UI and width')
    args = parser.parse_args()
    pi = args.pi.resolve(strict=True)
    assert hashlib.sha256(pi.read_bytes()).hexdigest() == PI_SHA, pi
    packages = artifacts(args.tarballs)
    evidence = args.evidence.resolve()
    evidence.mkdir(parents=True)
    dump(evidence / 'artifacts.json', {'pi': {'file': str(pi), 'sha256': PI_SHA}, 'packages': [
        {'name': name, 'version': version, **package[2]} for (name, version), package in packages.items()]})
    requests, commands = [], []
    try:
        with tempfile.TemporaryDirectory(prefix='pi-ask-t15-', dir='/tmp') as scratch, registry(packages, requests) as origin:
            exercise(pi, Path(scratch).resolve(), origin, evidence, packages, commands)
        assert requests and all(request['status'] == 200 for request in requests), requests
        for name, version in packages:
            assert {'method': 'GET', 'path': f'/{name}/-/{version}.tgz', 'status': 200} in requests
    finally:
        dump(evidence / 'commands.json', commands)
        dump(evidence / 'registry.json', requests)
    print('T15 / A22: exact local install, interactive ask, uninstall/reload, rollback and native history PASS')


if __name__ == '__main__':
    main()
