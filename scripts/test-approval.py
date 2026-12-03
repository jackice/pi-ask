"""Verify the published approval extension against the archived candidate UI in Pi."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile


SCRIPT = Path(__file__).resolve()
spec = importlib.util.spec_from_file_location('candidate_install', SCRIPT.with_name('test-install.py'))
install = importlib.util.module_from_spec(spec)
spec.loader.exec_module(install)
GATE = '@jackice/pi-approval-gate'
GATE_SHA = '8343c5d385f96721beffe1c52452d056e651377ff5e82afb20dfccd0c376cdd9'


RESULT_LINE = re.compile(rb'APPROVAL_RESULT (\{[^\r\n]+\})\r?\n')


def run(args, root, env):
    return subprocess.check_output(args, cwd=root, env=env, text=True, timeout=20)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pi', type=Path)
    parser.add_argument('gate_tarball', type=Path)
    parser.add_argument('evidence', type=Path)
    args = parser.parse_args()
    pi = args.pi.resolve(strict=True)
    assert hashlib.sha256(pi.read_bytes()).hexdigest() == install.PI_SHA
    assert hashlib.sha256(args.gate_tarball.read_bytes()).hexdigest() == GATE_SHA
    host = pi.parents[2]
    candidate = SCRIPT.parent.parent / 'evidence/p6/0.10.0/artifacts'
    packages = [candidate / 'jackice-pi-ui-0.10.0.tgz', candidate / 'jackice-pi-ask-0.1.0.tgz']
    for name, version, path in zip((install.UI, install.ASK), ('0.10.0', '0.1.0'), packages, strict=True):
        assert hashlib.sha256(path.read_bytes()).hexdigest() == install.PAIRS[name, version]
    evidence = args.evidence.resolve()
    evidence.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix='ask-approval-') as sandbox:
        root = Path(sandbox).resolve()
        project, home, agent, deps = (root / name for name in ('project', 'home', 'agent', 'packages'))
        for path in (project, home, agent, deps):
            path.mkdir()
        (agent / 'settings.json').write_text('{"approvalGate":{"mode":"always-ask"}}\n')
        env = {'PATH': os.environ['PATH'], 'HOME': str(home), 'TERM': 'xterm-256color',
               'PI_CODING_AGENT_DIR': str(agent), 'PI_OFFLINE': '1', 'npm_config_userconfig': str(root / 'empty.npmrc'),
               'npm_config_globalconfig': os.devnull, 'npm_config_fetch_retries': '0'}
        assert run([str(pi), '--version'], project, env).strip() == '1.7.0'
        (deps / 'package.json').write_text('{"private":true}\n')
        run(['npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', *map(str, packages)], deps, env)
        gate = deps / 'node_modules' / GATE
        gate.mkdir()
        with tarfile.open(args.gate_tarball) as archive:
            archive.extractall(gate, filter='data')
        gate = gate / 'package'
        manifest = json.loads((gate / 'package.json').read_text())
        assert (manifest['name'], manifest['version']) == (GATE, '0.2.0')
        gate_entry = gate / manifest['pi']['extensions'][0]
        ui_entry = deps / 'node_modules/@jackice/pi-ui/dist/index.js'
        (deps / 'node_modules/@earendil-works').symlink_to(host.parent)
        resolution = run(['node', '--experimental-import-meta-resolve', '--input-type=module', '-e',
                          'import{pathToFileURL,fileURLToPath}from"node:url";console.log(fileURLToPath(import.meta.resolve("@jackice/pi-ui",pathToFileURL(process.argv[1]).href)))',
                          str(gate_entry)], deps, env).strip()
        assert Path(resolution).samefile(ui_entry)
        install.dump(evidence / 'provenance.json', {
            'pi': {'version': '1.7.0', 'sha256': install.PI_SHA},
            'archives': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in [*packages, args.gate_tarball]},
            'resolved_gate_ui': resolution, 'npm_lock': json.loads((deps / 'package-lock.json').read_text()),
        })
        ask_entry = deps / 'node_modules/@jackice/pi-ask/dist/index.js'
        fixture = SCRIPT.parent.parent / 'tests/pty/approval-provider.ts'
        marker = project / 'approval-marker'
        for case, decision in [('escape', 'deny'), ('unarmed', 'deny'), ('allow', 'allow_once'),
                               ('timeout', 'timeout'), ('abort', 'cancelled'), ('scroll', 'deny')]:
            marker.unlink(missing_ok=True)
            argv = [pi, '--offline', '--no-session', '-ne', '-e', gate_entry, '-e', ask_entry, '-e', fixture,
                    '--model', 'faux', '--approval-ui', 'panel', '--approval-timeout-ms', '1800' if case == 'timeout' else '10000',
                    '--approval-arm-ms', '3000' if case == 'unarmed' else '0']
            with install.launch(argv, env, project, evidence, case, ready='APPROVAL_READY') as terminal:
                install.send(terminal, case)
                terminal.frame('candidate panel is active', 'Approval · bash', 'Allow once', 'Deny')
                assert not marker.exists()
                if case == 'escape':
                    terminal.send('escape denies', b'\x1b')
                elif case == 'unarmed':
                    terminal.send('premature confirmation', b'\r')
                    terminal.send('move to Deny while the same panel is still active', b'\x1b[B')
                    terminal.frame('premature Enter did not close the panel; Deny now focused',
                                   'Approval · bash', '> Deny')
                    assert not marker.exists() and not RESULT_LINE.search(terminal.output)
                    terminal.send('explicitly confirm Deny', b'\r')
                elif case == 'allow':
                    terminal.send('explicit confirmation', b'\r')
                elif case == 'abort':
                    terminal.send('fixture invokes public host Abort', b'\x07')
                elif case == 'scroll':
                    terminal.frame('first command page', '│ # APPROVAL_SCROLL_01', absent=('│ # APPROVAL_SCROLL_09',))
                    terminal.send('PageDown', b'\x1b[6~')
                    terminal.frame('second command page', '│ # APPROVAL_SCROLL_09', absent=('│ # APPROVAL_SCROLL_01',))
                    terminal.send('PageUp', b'\x1b[5~')
                    terminal.frame('returned to first page', '│ # APPROVAL_SCROLL_01', absent=('│ # APPROVAL_SCROLL_09',))
                    terminal.send('escape denies after preview', b'\x1b')
                terminal.raw('APPROVAL_RESULT ')
                terminal.wait('complete result line', lambda: RESULT_LINE.search(terminal.output))
                result, = RESULT_LINE.findall(terminal.output)
                event = json.loads(result)
                event['marker'] = marker.read_text() if marker.exists() else None
                install.dump(evidence / f'{case}-result.json', event)
                if decision == 'allow_once':
                    assert not event['isError'] and marker.read_bytes() == b'ok', event
                else:
                    assert not marker.exists() and event['isError'], (case, event)
                    assert event['result']['content'] == [{
                        'type': 'text', 'text': f'Blocked by approval gate ({decision}); command was not executed.',
                    }], event
                if case != 'abort':
                    terminal.frame('turn finished', 'APPROVAL_TURN_FINISHED', absent=('Approval · bash',))
                if case == 'allow':
                    install.send(terminal, 'same command again')
                    terminal.frame('same command requires a new approval', 'Approval · bash', 'Allow once', 'Deny')
                    assert marker.read_bytes() == b'ok'
                    terminal.send('deny the second call', b'\x1b')
                    terminal.wait('second result line', lambda: len(RESULT_LINE.findall(terminal.output)) == 2)
                    followup = json.loads(RESULT_LINE.findall(terminal.output)[1])
                    followup['marker'] = marker.read_text()
                    install.dump(evidence / 'allow-followup-result.json', followup)
                    assert followup['isError'] and followup['marker'] == 'ok'
                    assert followup['result']['content'] == [{
                        'type': 'text', 'text': 'Blocked by approval gate (deny); command was not executed.',
                    }], followup
                    terminal.frame('second panel removed', 'APPROVAL_TURN_FINISHED', absent=('Approval · bash',))
                install.send(terminal, '/approval-editor')
                terminal.frame('editor accepts commands again', 'APPROVAL_EDITOR_OK', absent=('Approval · bash',))
            print(f'{case}: PASS', flush=True)


if __name__ == '__main__':
    main()
