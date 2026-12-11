import json, os, subprocess, sys, tempfile
from pathlib import Path
sys.path.insert(0, '/Users/jackice/dev/src/github.com/jackice/pi-tool-ui/tests/pty')
from screen import render
from terminal import capture_tui
pi=os.environ.get('PI_BIN') or 'pi'
version=subprocess.run([pi,'--version'],capture_output=True,text=True,check=True).stdout.strip()
expected=os.environ.get('PI_EXPECT_VERSION')
assert expected is None or version==expected,(version,expected)
repo=Path(__file__).resolve().parents[2]; provider=repo/'tests/pty/ask-pad-provider.ts'; outdir=repo/'docs/evidence/ecosystem-layout'
for pad in (0,1):
 with tempfile.TemporaryDirectory(prefix=f'ask-pad-{pad}-') as d:
  root=Path(d); agent=root/'agent'; agent.mkdir()
  (agent/'settings.json').write_text(json.dumps({'outputPad':pad}))
  env=dict(PATH=os.environ['PATH'],HOME=str(root),TERM='xterm-256color',PI_CODING_AGENT_DIR=str(agent),PI_TELEMETRY='0')
  screen=capture_tui([pi,'--offline','--no-approve','--no-mcp','-nc','--no-session','-ne','-e',str(provider),'--model','ask-pad/local','--tools','ask-history','Run'],env,root,b'ASK_PAD_DONE',b'ASK_PAD_DONE',rows=60,cols=100)
  lines=[line.replace(str(root),'<ROOT>') for line in render(screen,columns=100,lines=60)]
  card=next(line for line in lines if '╭─ Ask' in line)
  leading=len(card)-len(card.lstrip(' '))
  assert leading==pad,(pad,leading,card)
  report={'host':version,'outputPad':pad,'leading':leading,'card':card}
  outdir.mkdir(parents=True,exist_ok=True)
  (outdir/f'ask-pad-{version}-p{pad}.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
  print(json.dumps({'pad':pad,'leading':leading},ensure_ascii=False))
print('ASK_PAD_PASS')
