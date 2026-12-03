# pi-ask

A terminal questionnaire tool for Pi 1.7.0. It is available only in an interactive Pi session and cannot authorize commands. Answers are visible to the model and may be retained in session history.

After release, install with `pi install npm:@jackice/pi-ask`. Remove it with `pi uninstall npm:@jackice/pi-ask` (add `-l -a` for a project-local install) and reload Pi. When another extension already registers `ask`, pi-ask leaves it untouched; disable the conflicting extension and reload if you want to use pi-ask instead.

## Candidate verification

Use Node 24 or newer, Python 3, Pi 1.7.0 on `PATH`, and a packed `@jackice/pi-ui` candidate. Set `PI_ASK_HOST_TYPES` to the installed Pi 1.7.0 `@earendil-works/pi-coding-agent` package directory. The script uses that installation for type-checking only and installs both candidate packages in a separate directory without Pi.

```sh
PI_ASK_HOST_TYPES=/path/to/pi-coding-agent \
PI_ASK_EXPORT=/tmp/pi-ask-session.html \
bash scripts/test-candidate.sh /path/to/pi-ui.tgz
```

Pi's HTML export sidebar can display the original tool arguments independently of the transcript renderer.
