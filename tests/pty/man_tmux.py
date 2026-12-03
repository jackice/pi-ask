"""Structural tmux check for the Ask card; MAN-01/02 visual review stays manual."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent


def run(entry, evidence):
    name = f'ask-man-{os.getpid()}'
    with tempfile.TemporaryDirectory(prefix='ask-man-') as home:
        command = (f'cd {home} && exec pi --agent-dir {home} --no-session -ne '
                   f'-e {entry} -e {HERE / "product-provider.ts"} --model faux')
        subprocess.run(['tmux', 'new-session', '-d', '-s', name, '-x', '80', '-y', '24', command], check=True)
        try:
            def capture():
                return subprocess.run(['tmux', 'capture-pane', '-p', '-t', name], capture_output=True, text=True, check=True).stdout

            def wait(marker, timeout=10):
                deadline = time.monotonic() + timeout
                while marker not in capture():
                    assert time.monotonic() < deadline, (marker, capture()[-1000:])
                    time.sleep(0.2)

            wait('ASK_E2E_READY')
            subprocess.run(['tmux', 'send-keys', '-t', name, 'submit', 'Enter'], check=True)
            wait('ASK_E2E_DATABASE')
            screen = capture()
            assert 'Ask' in screen and 'Enter submit' in screen
            subprocess.run(['tmux', 'send-keys', '-t', name, 'Down', 'Enter'], check=True)
            wait('ASK_E2E_VERIFIED')
            answer = capture()
            assert 'PostgreSQL' in answer
            print('man tmux card: PASS', flush=True)
            if evidence:
                evidence.mkdir(parents=True, exist_ok=True)
                version = subprocess.run(['tmux', '-V'], capture_output=True, text=True, check=True).stdout.strip()
                (evidence / 'tmux-card.txt').write_text(
                    f'{version}\nTERM=screen-256color\n' + screen + '\n---\n' + answer)
        finally:
            subprocess.run(['tmux', 'kill-session', '-t', name], check=False)


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']) if 'PI_ASK_ACCEPT_EVIDENCE' in os.environ else None
    run(entry, out)
