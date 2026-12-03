import argparse
import fcntl
from http.server import BaseHTTPRequestHandler, HTTPServer
from importlib.metadata import version
import json
import os
from pathlib import Path
import select
import signal
import struct
import subprocess
import tempfile
import termios
from threading import Thread
import time

import tiktoken


ROOT = Path(__file__).resolve().parents[1]
PROMPT = 'probe'
DONE = b'ASK_TOKEN_FINISHED'


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def measure(entry, questions, keys, cwd):
    requests = []

    class Endpoint(BaseHTTPRequestHandler):
        def do_POST(self):
            assert self.path == '/v1/chat/completions'
            requests.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
            if entry and questions and len(requests) == 1:
                delta = {'tool_calls': [{'index': 0, 'id': 'ask_token', 'type': 'function', 'function': {
                    'name': 'ask', 'arguments': canonical({'questions': questions})}}]}
                finish = 'tool_calls'
            else:
                delta, finish = {'content': DONE.decode()}, 'stop'
            chunk = {'id': 'ask-fixture', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'g0-schema',
                     'choices': [{'index': 0, 'delta': {'role': 'assistant', **delta}, 'finish_reason': finish}]}
            body = f'data: {canonical(chunk)}\n\ndata: [DONE]\n\n'.encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with tempfile.TemporaryDirectory(prefix='ask-token-') as home, HTTPServer(('127.0.0.1', 0), Endpoint) as server:
        master, slave = os.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
        args = ['pi', '--agent-dir', home, '--no-session', '-ne', '-e', str(ROOT / 'tests/pty/token-provider.ts'),
                '--model', 'g0-schema', '--system-prompt', 'G0 fixed system prompt', '--no-context-files']
        if entry:
            args += ['-e', str(entry)]
        proc = subprocess.Popen(args, cwd=cwd, stdin=slave, stdout=slave, stderr=slave,
                                env={**os.environ, 'TERM': 'xterm-256color',
                                     'PI_ASK_TOKEN_URL': f'http://127.0.0.1:{server.server_port}/v1'})
        os.close(slave)
        worker = Thread(target=server.serve_forever)
        worker.start()
        output = bytearray()

        def wait(marker):
            deadline = time.monotonic() + 5
            while marker not in output:
                remaining = deadline - time.monotonic()
                assert remaining > 0 and select.select([master], [], [], remaining)[0], (marker, bytes(output[-2000:]))
                output.extend(os.read(master, 65536))

        try:
            wait(b'ASK_TOKEN_READY')
            os.write(master, (PROMPT + '\r').encode())
            for marker, data in keys:
                wait(marker)
                output.clear()
                os.write(master, data)
            wait(DONE)
        finally:
            proc.send_signal(signal.SIGTERM)
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            os.close(master)
            server.shutdown()
            worker.join()
    assert len(requests) == (2 if questions else 1), requests
    return requests


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('entry', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    entry = args.entry.resolve(strict=True)
    assert version('tiktoken') == '0.12.0'
    encoder = tiktoken.encoding_for_model('gpt-4o')
    assert encoder.name == 'o200k_base'

    def count(value):
        return len(encoder.encode_ordinary(canonical(value)))

    with tempfile.TemporaryDirectory(prefix='ask-token-project-') as cwd:
        collect(entry, args.output, count, cwd)


def collect(entry, output, count, cwd):
    base, = measure(None, [], [], cwd)
    hello, = measure(entry, [], [], cwd)
    assert [tool for tool in hello['tools'] if tool['function']['name'] != 'ask'] == base['tools']
    assert {k: v for k, v in hello.items() if k != 'tools'} == {k: v for k, v in base.items() if k != 'tools'}, (
        {k: (base.get(k), hello.get(k)) for k in base.keys() | hello.keys() if k != 'tools' and base.get(k) != hello.get(k)})
    delta = count(hello) - count(base)
    evidence = {'adapter': 'openai-completions', 'tokenizer': 'o200k_base/tiktoken 0.12.0',
                'hello': {'a': base, 'b': hello, 'a_tokens': count(base), 'b_tokens': count(hello), 'delta': delta}, 'fixtures': []}

    for name, size, options, multi in [('single', 1, 3, False), ('three', 3, 4, False), ('note', 1, 3, True)]:
        questions = [dict(id=f'q{i}', question=f'TOKEN_QUESTION_{i}', type='multi' if multi else 'single',
                          options=[{'label': f'Choice {j}'} for j in range(options)]) for i in range(size)]
        actions = [(q['question'].encode(), b'\r') for q in questions]
        answers = {q['id']: {'selected': ['Choice 0']} for q in questions}
        if size > 1:
            actions += [('← back'.encode(), b'\x1b[Z\r')]
        if multi:
            actions = [(b'TOKEN_QUESTION_0', b' n'), (b'Note', b'fit\r'), (b'Submit', b'\r')]
            answers['q0']['notes'] = [{'option': 'Choice 0', 'text': 'fit'}]
        requests = measure(entry, questions, actions, cwd)
        results = [msg['content'] for msg in requests[1]['messages'] if msg['role'] == 'tool']
        assert len(results) == 1 and json.loads(results[0]) == {'status': 'submitted', 'answers': answers}, results
        evidence['fixtures'].append({'name': name, 'requests': requests, 'input_tokens': [count(r) for r in requests],
                                     'arguments_tokens': count({'questions': questions}), 'result_tokens': count(json.loads(results[0])),
                                     'provider_output_cache_usage': None})
    output.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n')
    print(f'B11: {delta} tokens (limit 450); B12: {len(evidence["fixtures"])} request pairs')
    assert delta <= 450


if __name__ == '__main__':
    main()
