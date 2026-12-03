from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from importlib.metadata import version
import os
from pathlib import Path
import subprocess
import tempfile
import sys
from threading import Thread


requests = []


class Endpoint(BaseHTTPRequestHandler):
    def do_POST(self):
        requests.append((self.path, json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
        if len(requests) == 1 and any(tool['function']['name'] == 'ask' for tool in requests[0][1]['tools']):
            delta = {'tool_calls': [{'index': 0, 'id': 'call_g0', 'type': 'function', 'function': {
                'name': 'ask', 'arguments': '{"questions":[{"id":"q","question":"Fixture?"}]}'}}]}
            finish = 'tool_calls'
        else:
            delta, finish = {'content': 'G0_PROVIDER_DONE'}, 'stop'
        chunk = {'id': 'g0', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'g0-schema',
                 'choices': [{'index': 0, 'delta': {'role': 'assistant', **delta}, 'finish_reason': finish}]}
        body = f'data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n'.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


probe = Path(__file__).resolve().with_suffix('.ts')


def run(agent, baseline):
    requests.clear()
    with HTTPServer(('127.0.0.1', 0), Endpoint) as server:
        worker = Thread(target=server.serve_forever)
        worker.start()
        try:
            result = subprocess.run(
                ['pi', '--agent-dir', agent, '--no-session', '-ne', '-e', str(probe),
                 '--model', 'g0-schema', '--system-prompt', 'G0 fixed system prompt',
                 '--no-context-files', '--mode', 'json', 'probe'], cwd=agent,
                env={**os.environ, 'G0_LOOPBACK_URL': f'http://127.0.0.1:{server.server_port}/v1',
                     'G0_SCHEMA_BASELINE': '1' if baseline else '0'},
                capture_output=True, text=True, timeout=12)
        finally:
            server.shutdown()
            worker.join()
    assert result.returncode == 0, (result.stdout, result.stderr)
    return result


with tempfile.TemporaryDirectory(prefix='pi-ask-schema-') as agent:
    if '--token-baseline' in sys.argv:
        run(agent, baseline=True)
        assert len(requests) == 1
        baseline_request = requests[0][1]
    result = run(agent, baseline=False)
assert len(requests) == 2, (requests, result.stdout, result.stderr)
path, first = requests[0]
assert path == '/v1/chat/completions'
ask, = (tool['function'] for tool in first['tools'] if tool['function']['name'] == 'ask')
schema = ask['parameters']
assert schema['type'] == 'object' and schema['required'] == ['questions']
assert schema['additionalProperties'] is False
items = schema['properties']['questions']['items']
assert items['required'] == ['id', 'question']
assert items['properties']['type']['enum'] == ['single', 'multi', 'text']
assert any(message['role'] == 'tool' and message['content'] == 'G0_SERIALIZATION_RESULT'
           for message in requests[1][1]['messages'])
events = map(json.loads, result.stdout.splitlines())
execution, = (event for event in events if event.get('type') == 'tool_execution_end')
assert execution['toolName'] == 'ask' and execution['isError'] is False
assert execution['result']['details'] == {'version': 1}
assert 'G0_PROVIDER_DONE' in result.stdout
print('production adapter + tool result: PASS')

if '--token-baseline' in sys.argv:
    import tiktoken

    assert version('tiktoken') == '0.12.0'
    encoder = tiktoken.encoding_for_model('gpt-4o')
    assert encoder.name == 'o200k_base'
    assert [tool for tool in first['tools'] if tool['function']['name'] != 'ask'] == baseline_request['tools']
    assert {key: value for key, value in first.items() if key != 'tools'} == {
        key: value for key, value in baseline_request.items() if key != 'tools'}
    a, b = (len(encoder.encode_ordinary(json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(',', ':'))))
            for body in (baseline_request, first))
    print(f'gpt-4o/o200k_base tiktoken 0.12.0: A={a} B={b} delta={b - a}')
