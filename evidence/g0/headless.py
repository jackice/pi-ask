import json
import os
from pathlib import Path
import subprocess
import selectors
import tempfile
import time


probe = Path(__file__).resolve().with_name('lifecycle.ts')
with tempfile.TemporaryDirectory(prefix='pi-ask-headless-') as agent:
    pi = ['pi', '--agent-dir', agent, '--no-session', '-ne', '-e', str(probe), '--model', 'faux']
    for mode in ('print', 'json', 'rpc'):
        args = ['--print', 'probe'] if mode == 'print' else ['--mode', mode]
        if mode == 'json':
            args.append('probe')
        with subprocess.Popen(pi + args, cwd=agent, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as child:
            if mode == 'rpc':
                child.stdin.write(json.dumps({'id': 'prompt', 'type': 'prompt', 'message': 'probe'}) + '\n')
                child.stdin.flush()
            try:
                if mode == 'rpc':
                    # RPC closes on stdin EOF; wait for the turn before closing the pipe.
                    chunks = bytearray()
                    deadline = time.monotonic() + 5
                    with selectors.DefaultSelector() as selector:
                        selector.register(child.stdout, selectors.EVENT_READ)
                        while b'"type":"agent_settled"' not in chunks:
                            assert selector.select(max(0, deadline - time.monotonic())), 'RPC did not settle'
                            chunk = os.read(child.stdout.fileno(), 65536)
                            assert chunk, 'RPC exited before settling'
                            chunks.extend(chunk)
                    output = chunks.decode()
                    child.stdin.close()
                    assert child.wait(timeout=5) == 0
                else:
                    output, _ = child.communicate(timeout=5)
                    assert child.returncode == 0
            finally:
                if child.poll() is None:
                    child.kill()
        assert 'G0_TURN_DONE' in output and 'G0_VIEW_' not in output
        if mode != 'print':
            events = map(json.loads, output.splitlines())
            result, = (event for event in events if event.get('type') == 'tool_execution_end')
            assert result['toolName'] == 'ask' and result['isError'] is True
            assert result['result']['content'] == [{'type': 'text', 'text': 'Tool ask not found'}]
        print(f'{mode}: PASS')
