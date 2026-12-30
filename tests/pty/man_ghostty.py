"""Drive an 8-question Ask scene inside a real Ghostty window and capture frames."""
import fcntl
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
WINID = Path('/tmp/omp-winid.swift')


def window_id(title, timeout=10):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        out = subprocess.run(['swift', str(WINID), title], capture_output=True, text=True).stdout
        for line in out.splitlines():
            wid, _, name = line.partition('\t')
            if title in name:
                return int(wid)
        time.sleep(0.5)
    raise AssertionError(('window not found', title))


def capture(title, path):
    subprocess.run(['screencapture', '-x', '-l', str(window_id(title)), str(path)], check=True)


def pane(session):
    return subprocess.run(['tmux', 'capture-pane', '-p', '-t', session], capture_output=True, text=True, check=True).stdout


def wait(session, marker, timeout=20):
    deadline = time.monotonic() + timeout
    while marker not in pane(session):
        assert time.monotonic() < deadline, (marker, pane(session)[-800:])
        time.sleep(0.2)


def run(entry, evidence, theme, opacity):
    tag = f'MAN8-{theme or "default"}-{opacity}'.replace('/', '_')
    session = f'man8-{os.getpid()}-{abs(hash(tag)) % 1000}'
    with tempfile.TemporaryDirectory(prefix='ask-man8-') as home:
        # Pi 1.9+ 在全新 agent-dir 首次进入交互界面会显示 Radius 引导层，测试预先标记已展示。
        (Path(home) / 'settings.json').write_text('{"radiusIntroShown": true}\n')
        command = (f'cd {home} && exec pi --agent-dir {home} --no-session -ne '
                   f'-e {entry} -e {HERE / "man8-provider.ts"} --model faux')
        subprocess.run(['tmux', 'new-session', '-d', '-s', session, '-x', '100', '-y', '36', command], check=True)
        args = ['open', '-na', 'Ghostty', '--args', f'--title={tag}']
        if theme or opacity:
            config = Path(f'/tmp/man-ghostty-{abs(hash(tag)) % 10000}.conf')
            lines = []
            if theme:
                lines.append(f'theme = {theme}')
            if opacity:
                lines.append(f'background-opacity = {opacity}')
            config.write_text('\n'.join(lines) + '\n')
            args.append(f'--config-file={config}')
        args += ['-e', 'tmux', 'attach', '-t', session]
        subprocess.run(args, check=True)
        try:
            window_id(tag)
            wait(session, 'MAN8_READY')
            subprocess.run(['tmux', 'send-keys', '-t', session, 'man8', 'Enter'], check=True)
            wait(session, 'MAN_Q1')
            capture(tag, evidence / f'{tag}-q1.png')
            subprocess.run(['tmux', 'resize-window', '-t', session, '-x', '60', '-y', '30'], check=True)
            time.sleep(0.5)
            capture(tag, evidence / f'{tag}-q1-narrow.png')
            subprocess.run(['tmux', 'resize-window', '-t', session, '-x', '100', '-y', '36'], check=True)
            time.sleep(0.5)
            for _ in range(8):
                subprocess.run(['tmux', 'send-keys', '-t', session, '-l', '1'], check=True)
                time.sleep(0.25)
                subprocess.run(['tmux', 'send-keys', '-t', session, 'Right'], check=True)
                time.sleep(0.25)
            wait(session, 'Review')
            capture(tag, evidence / f'{tag}-review.png')
            subprocess.run(['tmux', 'send-keys', '-t', session, 'Tab'], check=True)
            time.sleep(0.15)
            subprocess.run(['tmux', 'send-keys', '-t', session, 'Enter'], check=True)
            wait(session, 'MAN8_DONE', timeout=30)
            capture(tag, evidence / f'{tag}-done.png')
            subprocess.run(['tmux', 'resize-window', '-t', session, '-x', '60', '-y', '30'], check=True)
            time.sleep(0.6)
            capture(tag, evidence / f'{tag}-narrow.png')
            subprocess.run(['tmux', 'send-keys', '-t', session, '-l', 'man8'], check=True)
            subprocess.run(['tmux', 'send-keys', '-t', session, 'Enter'], check=True)
            wait(session, 'MAN_Q1')
            subprocess.run(['tmux', 'send-keys', '-t', session, 'Escape'], check=True)
            time.sleep(0.4)
            subprocess.run(['tmux', 'send-keys', '-t', session, '-l', 'after-cancel'], check=True)
            time.sleep(0.5)
            capture(tag, evidence / f'{tag}-cancel-focus.png')
            (evidence / f'{tag}.pane.txt').write_text(pane(session))
            print(f'{tag}: PASS', flush=True)
        finally:
            subprocess.run(['tmux', 'kill-session', '-t', session], check=False)
            time.sleep(1)


if __name__ == '__main__':
    entry = Path(os.environ['PI_ASK_TEST_ENTRY']).resolve(strict=True)
    out = Path(os.environ['PI_ASK_ACCEPT_EVIDENCE']).resolve()
    out.mkdir(parents=True, exist_ok=True)
    WINID.write_text('''import CoreGraphics
import Foundation
let want = CommandLine.arguments[1]
let list = CGWindowListCopyWindowInfo([.excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
for w in list {
    let owner = w[kCGWindowOwnerName as String] as? String ?? ""
    if owner.lowercased().contains("ghostty") {
        let name = w[kCGWindowName as String] as? String ?? ""
        if name.contains(want) { print("\\(w[kCGWindowNumber as String] ?? 0)\\t\\(name)") }
    }
}
''')
    run(entry, out, None, None)
    run(entry, out, 'Catppuccin Mocha', '0.85')
