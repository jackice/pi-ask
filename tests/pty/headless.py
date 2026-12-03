"""Verify the installed candidate stays out of print, JSON and RPC modes."""
import json
import os
from pathlib import Path
import selectors
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent


def run(entry, mode, agent):
    pi = ['pi', '--agent-dir', agent, '--no-session', '-ne', '-e', str(entry),
          '-e', str(HERE / 'headless-provider.ts'), '--model', 'faux']
    if mode == 'print':
        argv = pi + ['--print', 'probe']
        result = subprocess.run(argv, cwd=agent, capture_output=True, text=True, timeout=20)
        output = result.stdout + result.stderr
        assert result.returncode == 0, (mode, output)
        return output
    if mode == 'json':
        argv = pi + ['--mode', 'json', 'probe']
        result = subprocess.run(argv, cwd=agent, capture_output=True, text=True, timeout=20)
        assert result.returncode == 0, (mode, result.stdout, result.stderr)
        return result.stdout + result.stderr
    with subprocess.Popen(pi + ['--mode', 'rpc'], cwd=agent, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as child:
        assert child.stdin and child.stdout
        child.stdin.write(json.dumps({'id': 'p', 'type': 'prompt', 'message': 'probe'}) + '\n')
        child.stdin.flush()
        chunks = bytearray()
        deadline = time.monotonic() + 20
        with selectors.DefaultSelector() as selector:
            selector.register(child.stdout, selectors.EVENT_READ)
            while b'"type":"agent_settled"' not in chunks:
                assert selector.select(max(0, deadline - time.monotonic())), 'RPC settled timeout'
                chunk = os.read(child.stdout.fileno(), 65536)
                assert chunk, 'RPC exited early'
                chunks.extend(chunk)
        child.stdin.close()
        assert child.wait(timeout=5) == 0
        return chunks.decode()


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='ask-headless-') as agent:
        for mode in ('print', 'json', 'rpc'):
            output = run(entry, mode, agent)
            assert 'ASK_HEADLESS_OK' in output, (mode, output[-2000:])
            assert 'ASK_HEADLESS_DONE' in output, (mode, output[-2000:])
            assert '│ Ask' not in output and 'Ask ─' not in output, (mode, 'ask UI rendered')
            print(f'headless {mode}: PASS', flush=True)
