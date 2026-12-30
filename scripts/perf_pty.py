"""Pi 1.7.0 PTY sampler; install pyte==0.8.2 outside the candidate package."""
import argparse
import codecs
from contextlib import contextmanager
import fcntl
import json
import math
import os
from pathlib import Path
import pty
import re
import select
import signal
import statistics
import struct
import subprocess
import tempfile
import sys
import termios
import time

import pyte

SCRIPTS = Path(__file__).resolve().parent
BEGIN = b'\x1b[?2026h'
END = b'\x1b[?2026l'
DIAGNOSTIC = re.compile(rb'PERF_(?:INIT_NS=\d+|COUNTS=\d+,\d+,\d+;MESSAGES=\d+|RESOURCES=\{[^\r\n]+\})\r?\n')
TITLE = re.compile(r'^(?:╭─\s*|)Ask(?:\s|$).*$')


def rank(values, quantile=.95):
    return sorted(values)[math.ceil(len(values) * quantile) - 1]


def milliseconds(ns):
    return ns / 1_000_000


def timestamp_ns():
    # Node/libuv uses mach_continuous_time on this macOS; Python monotonic uses mach_absolute_time.
    if sys.platform == 'darwin':
        return time.clock_gettime_ns(time.CLOCK_MONOTONIC_RAW)
    return time.monotonic_ns()


class Terminal:
    def __init__(self, pi, work, columns, rows, extensions, model=None, extra_env=None):
        self.screen = pyte.Screen(columns, rows)
        self.parser = pyte.Stream(self.screen)
        self.decoder = codecs.getincrementaldecoder('utf-8')('replace')
        self.pending = bytearray()
        self.transcript = bytearray()
        self.frames = 0
        # Set the slave dimensions before Pi gets its first chance to inspect the terminal.
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))
        env = os.environ | {'TERM': 'xterm-256color'} | (extra_env or {})
        args = [str(pi), '--offline', '--agent-dir', str(work / 'agent'), '--no-session', '-ne']
        if model:
            args.extend(['--model', model])
        for extension in extensions:
            args.extend(['-e', str(extension)])
        self.start = timestamp_ns()
        try:
            self.proc = subprocess.Popen(args, cwd=work, env=env, stdin=slave, stdout=slave,
                                         stderr=slave, start_new_session=True)
        except BaseException:
            os.close(master)
            raise
        finally:
            os.close(slave)
        self.fd = master

    def __enter__(self):
        return self

    def __exit__(self, *_):
        if self.proc.poll() is None:
            self.proc.send_signal(signal.SIGHUP)
        os.close(self.fd)
        try:
            self.proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()

    def write(self, key):
        before = timestamp_ns()
        assert os.write(self.fd, key) == len(key)
        return before

    def read(self, timeout):
        if not select.select([self.fd], [], [], timeout)[0]:
            return
        chunk = os.read(self.fd, 65536)
        observed = timestamp_ns()
        if not chunk:
            raise RuntimeError(f'Unexpected Pi exit; tail={bytes(self.transcript[-2400:])!r}')
        self.transcript.extend(chunk)
        self.pending.extend(chunk)
        frames = []
        while (end := self.pending.find(END)) >= 0:
            data = bytes(self.pending[:end]).replace(BEGIN, b'')
            del self.pending[:end + len(END)]
            self.parser.feed(self.decoder.decode(DIAGNOSTIC.sub(b'', data)))
            self.frames += 1
            frames.append((observed, self.frames, self.screen.display))
        yield from frames

    def wait_frame(self, predicate, timeout=4):
        deadline = time.monotonic() + timeout
        while (remaining := deadline - time.monotonic()) > 0:
            match = None
            for stamp, sequence, lines in self.read(remaining):
                self.observed_frame = sequence
                if predicate(lines) and match is None:
                    match = stamp, lines
            if match is not None:
                return match
        raise RuntimeError(f'Missing frame; last screen={self.screen.display!r}; tail={bytes(self.transcript[-1500:])!r}')


@contextmanager
def isolated():
    with tempfile.TemporaryDirectory(prefix='pi-ask-perf-') as path:
        work = Path(path) / 'perf-ready'
        work.mkdir()
        yield work


def measure_cold(args):
    groups = {'A': [*args.extension, args.install / 'perf-baseline.ts'],
              'B': [*args.extension, args.install / 'perf-baseline.ts', args.entry], 'Pi': []}
    data = []
    for pair in range(args.pairs):
        order = ['A', 'B'] if pair % 2 == 0 else ['B', 'A']
        if pair < args.reference:
            order.insert(pair % 3, 'Pi')
        for group in order:
            with isolated() as work, Terminal(args.pi, work, 80, 24, groups[group]) as term:
                # Native footer path + native editor separator, in one completed redraw in every variant.
                ready, lines = term.wait_frame(lambda screen: any('pi-ask-perf-' in row for row in screen)
                                               and sum('─' * 30 in row for row in screen) >= 2)
                point = {'pair': pair, 'group': group, 'start_ns': term.start, 'ready_ns': ready,
                         'ready_ms': milliseconds(ready - term.start)}
                if args.rss:
                    remaining = ready + 2_000_000_000 - timestamp_ns()
                    if remaining > 0:
                        time.sleep(remaining / 1_000_000_000)
                    point['rss_kib'] = int(subprocess.check_output(
                        ['ps', '-o', 'rss=', '-p', str(term.proc.pid)], text=True).strip())
                    point['rss_observed_ms_after_ready'] = milliseconds(timestamp_ns() - ready)
                data.append(point)
    summaries = {}
    for group in groups:
        points = [sample for sample in data if sample['group'] == group]
        if points:
            summaries[group] = {f'{metric}_{stat}': func([point[metric] for point in points])
                                for metric in ('ready_ms', 'rss_kib') if metric in points[0]
                                for stat, func in [('median', statistics.median), ('p95', rank)]}
    delta = {}
    if args.rss:
        a = {p['pair']: p['rss_kib'] for p in data if p['group'] == 'A'}
        diff = [(p['rss_kib'] - a[p['pair']]) / 1024 for p in data if p['group'] == 'B']
        delta['paired_rss_mib_median'] = statistics.median(diff)
        delta['paired_rss_mib_p95'] = rank(diff)
    else:
        delta['p95_delta_ms'] = summaries['B']['ready_ms_p95'] - summaries['A']['ready_ms_p95']
    passed = (delta['paired_rss_mib_median'] <= 5 if args.rss else delta['p95_delta_ms'] <= 20) and args.pairs >= 50
    return {'marker_rows': [line.strip() for line in lines if 'pi-ask-perf-' in line or '─' * 30 in line],
            'samples': data, 'groups': summaries, 'delta': delta, 'pass': passed}


def region(lines):
    last = next((i for i, line in enumerate(lines) if line.strip() == 'PERF_HOST_BELOW'), None)
    first = next((i for i in range(last - 1, -1, -1) if TITLE.fullmatch(lines[i])), None) if last is not None else None
    if first is None or last is None or first >= last:
        return None
    body = [line.rstrip() for line in lines[first:last]]
    if not any(re.search(r'Esc (?:cancel|discard|back)', line) for line in body[-2:]):
        return None
    return first, last, body


def measure_keys(args):
    result = {'init': [], 'keys': [], 'frames': [], 'routes': [], 'observed_heights': []}
    extensions = [*args.extension, args.entry, SCRIPTS / 'perf-provider.ts']
    for columns, rows in args.size:
        size = f'{columns}x{rows}'
        fixed_height = min(16, rows - 10) + 4
        with isolated() as work, Terminal(args.pi, work, columns, rows, extensions, 'faux') as term:
            term.wait_frame(lambda lines: any(line.strip() == 'PERF_HOST_BELOW' for line in lines))
            before_files = {str(path.relative_to(work)) for path in work.rglob('*') if path.is_file()}
            for turn in range(args.turns):
                def observe(pattern, active_required=False):
                    def check(lines):
                        active = region(lines)
                        if active:
                            result['observed_heights'].append([size, turn, term.observed_frame, active[1] - active[0]])
                            return re.search(pattern, '\n'.join(active[2]))
                        if active_required:
                            result['observed_heights'].append([size, turn, term.observed_frame, 0])
                        return False

                    return term.wait_frame(check)

                def sample(key, pattern, name):
                    before = term.write(key)
                    after, lines = observe(pattern, active_required=True)
                    first, last, body = region(lines)
                    point = {'size': size, 'turn': turn, 'name': name, 'key_hex': key.hex(),
                             'start_ns': before, 'end_ns': after, 'ms': milliseconds(after - before),
                             'top': first, 'height': last - first}
                    result['keys'].append(point)
                    if turn == 0:
                        result['frames'].append({'size': size, 'step': name, 'lines': body})

                mark = len(term.transcript)
                sent = term.write(b'perf\r')
                after, lines = observe(r'> \[ \] 1\. One1')
                stamps = re.findall(rb'PERF_INIT_NS=(\d+)', term.transcript[mark:])
                assert len(stamps) == 1, (size, turn, stamps)
                started = int(stamps[0])
                assert sent <= started <= after, (sent, started, after)
                first, last, body = region(lines)
                result['init'].append({'size': size, 'turn': turn, 'start_ns': started, 'end_ns': after,
                                       'ms': milliseconds(after - started), 'top': first, 'height': last - first})
                if turn == 0:
                    result['frames'].append({'size': size, 'step': 'init', 'lines': body})
                sample(b'\x1b[B', r'> \[ \] 2\. Two1', 'focus-down')
                sample(b' ', r'> \[x\] 2\. Two1', 'select')
                sample(b' ', r'> \[ \] 2\. Two1', 'deselect')
                sample(b'\r', r'Error: Answer this question first\.', 'error')
                sample(b'\x1b[C', r'Ask[^\n]+2/3', 'next-question')
                sample(b'\x1b[C', r'Ask[^\n]+3/3', 'last-question')
                sample(b'\x1b[C', r'Ask[^\n]+Review', 'review')
                sample(b'\x1b[D', r'Ask[^\n]+3/3', 'review-back')
                sample(b'5', r'(?s)(?=.*Other \(custom\))(?=.*Esc discard)', 'edit-other')
                sample(b'x', r'x▏', 'insert-text')
                sample(b'\x1b', r'Esc cancel', 'discard-edit')
                sample(b'?', r'Ask[^\n]+Discuss', 'discuss')
                sample(b'\x1b', r'Ask[^\n]+3/3', 'leave-discuss')
                if size == '40x12' and turn == 0:
                    sample(b']', r'↑', 'scroll-down')
                mark = len(term.transcript)
                term.write(b'\x1b')
                counts = f'PERF_COUNTS={turn + 1},{turn + 1},{2 * (turn + 1)};'.encode()
                term.wait_frame(lambda lines: counts in term.transcript[mark:] and region(lines) is None)

            term.write(b'perf-submit\r')
            term.wait_frame(lambda lines: (active := region(lines)) and
                            any('> ( ) 1. One1' in row for row in active[2]))
            mark = len(term.transcript)
            term.write(b'\r')
            total = args.turns + 1
            counts = f'PERF_COUNTS={total},{total},{2 * total};'.encode()
            term.wait_frame(lambda lines: counts in term.transcript[mark:] and region(lines) is None)

            after_files = {str(path.relative_to(work)) for path in work.rglob('*') if path.is_file()}
            result['routes'].append({'size': size, 'completed': total, 'asks': total, 'cancelled': args.turns, 'submitted': 1,
                                     'model_calls': 2 * total, 'expected_calls': 2 * total,
                                     'files_before': sorted(before_files), 'files_added': sorted(after_files - before_files),
                                     'expected_height': fixed_height})

    result['stats'] = {}
    for metric, limit, minimum in [('keys', 16, 200), ('init', 50, 1)]:
        data = result[metric]
        by_size = {route['size']: rank([point['ms'] for point in data if point['size'] == route['size']])
                   for route in result['routes']}
        result['stats'][metric] = {'count': len(data), 'p95_ms': rank([p['ms'] for p in data]),
                                   'by_size_p95_ms': by_size,
                                   'pass': len(data) >= minimum and max(by_size.values()) <= limit}
    expected = {route['size']: route['expected_height'] for route in result['routes']}
    result['stats']['height'] = {'pass': all(expected[size] == height for size, _, _, height in result['observed_heights'])}
    result['stats']['calls_and_files'] = {'pass': all(not route['files_added'] for route in result['routes'])}
    result['pass'] = all(metric['pass'] for metric in result['stats'].values())
    return result


def measure_idle(args):
    snapshots = {}
    groups = {
        'A': [*args.extension, args.install / 'perf-baseline.ts', SCRIPTS / 'perf-provider.ts'],
        'B': [*args.extension, args.install / 'perf-baseline.ts', args.entry, SCRIPTS / 'perf-provider.ts'],
    }
    preload = os.environ.get('NODE_OPTIONS', '') + f' --import={SCRIPTS / "perf-resources.mjs"}'
    for group, extensions in groups.items():
        with isolated() as work, Terminal(args.pi, work, 80, 24, extensions, 'faux', {'NODE_OPTIONS': preload}) as term:
            term.wait_frame(lambda lines: any(line.strip() == 'PERF_HOST_BELOW' for line in lines))
            if group == 'B':
                term.write(b'perf-submit\r')
                term.wait_frame(lambda lines: (active := region(lines)) and
                                any('> ( ) 1. One1' in row for row in active[2]))
                mark = len(term.transcript)
                term.write(b'\r')
                term.wait_frame(lambda lines: b'PERF_COUNTS=1,1,2;' in term.transcript[mark:] and region(lines) is None)
            start = time.monotonic()
            snapshots[group] = []
            for second in ([0] if group == 'A' else [0, 15, 30, 45, 60]):
                while (remaining := start + second - time.monotonic()) > 0:
                    for _ in term.read(remaining):
                        pass
                mark = len(term.transcript)
                term.proc.send_signal(signal.SIGUSR2)
                deadline = time.monotonic() + 2
                report = None
                while (remaining := deadline - time.monotonic()) > 0:
                    for _ in term.read(remaining):
                        pass
                    report = re.search(rb'PERF_RESOURCES=(\{[^\r\n]+\})\r?\n', term.transcript[mark:])
                    if report:
                        break
                if report is None:
                    raise RuntimeError('Missing idle resource snapshot')
                snapshots[group].append({'elapsed_s': time.monotonic() - start, **json.loads(report[1])})
    handles = {'Timeout', 'Immediate', 'TCPSERVERWRAP', 'TCPWRAP', 'TLSWRAP',
               'HTTPINCOMINGMESSAGE', 'HTTPCLIENTREQUEST', 'UDPWRAP', 'PROCESSWRAP'}
    passed = snapshots['B'][-1]['elapsed_s'] >= 60 and all(
        not (handles & sample['active']['extension'].keys()) for sample in snapshots['B']
    )
    return {'samples': snapshots, 'pass': passed}


MODES = {'cold': measure_cold, 'rss': measure_cold, 'keys': measure_keys, 'idle': measure_idle}


def dimensions(value):
    columns, rows = map(int, value.split('x'))
    if columns < 40 or rows < 12:
        raise argparse.ArgumentTypeError('Provide columns×rows at least 40×12 (e.g. 80x24)')
    return columns, rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=MODES)
    parser.add_argument('install', type=Path)
    parser.add_argument('--pi', required=True, type=Path, help='Explicit path to Pi 1.7.0 CLI')
    parser.add_argument('--pairs', type=int, default=50)
    parser.add_argument('--reference', type=int, default=50)
    parser.add_argument('--turns', type=int, default=6)
    parser.add_argument('--size', action='append', type=dimensions)
    parser.add_argument('--extension', action='append', default=[], type=Path)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.install = args.install.resolve(strict=True)
    args.pi = args.pi.resolve(strict=True)
    actual_version = subprocess.check_output([str(args.pi), '--version'], text=True).strip()
    if actual_version != '1.7.0':
        parser.error(f'This fixture requires Pi 1.7.0; got {actual_version!r}')
    args.extension = [path.resolve(strict=True) for path in args.extension]
    args.entry = args.install / 'node_modules/@jackice/pi-ask/dist/index.js'
    args.rss = args.mode == 'rss'
    args.size = args.size or [(40, 12), (80, 24), (120, 40), (240, 60)]
    result = MODES[args.mode](args)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(result.get('stats') or {key: val for key, val in result.items() if key != 'samples'})
    raise SystemExit(0 if result['pass'] else 1)


if __name__ == '__main__':
    main()
