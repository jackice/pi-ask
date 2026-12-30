# pi-ask

A terminal questionnaire tool for Pi (verified on 1.7.0 and 1.9.1). It is available only in an interactive Pi session and cannot authorize commands. Answers are visible to the model and may be retained in session history.

After release, install with `pi install npm:@jackice/pi-ask`. Remove it with `pi uninstall npm:@jackice/pi-ask` (add `-l -a` for a project-local install) and reload Pi. When another extension already registers `ask`, pi-ask leaves it untouched; disable the conflicting extension and reload if you want to use pi-ask instead.

## Interaction

- Single choice: `↑`/`↓` move between answer rows, `Enter` confirms the focused option, number keys select without submitting, and `Space` toggles the focused option.
- Multi choice: `Space` toggles the focused option, number keys select without applying, and `Enter` confirms the current selection; empty answers are rejected with a required hint.
- Multiple questions: the top bar is read-only progress. `←`/`→` move between questions (and into/out of Review), while `Tab` jumps from the answer area directly to the primary action (`Next`/`Review`); `Shift+Tab` returns to the answer area. `Remove Other` is reachable only while a custom answer exists.
- Text answers: `Enter` opens the editor; in multiline text `Enter` inserts a newline and `Ctrl+Enter` saves (or `Tab` to `Done` then `Enter`). Inline `Other` and `Note` editors save with `Enter`. `Esc` discards only the current edit.
- Notes and custom answers: press `n` on a selected option to add or edit its note; saving a blank note removes it. Clearing a selection removes its note. `Remove Other` clears the custom answer without touching other selections.
- Review: opens with focus on the first unanswered question (or the first question). `Enter` edits the focused question and returns to Review after a valid confirmation; `Tab` moves one step to `Submit answers` and `Shift+Tab` returns to the questions. `←` goes back to the last question.
- General: `?` opens Discuss (save, then explicitly send); `[`/`]` page long content; `Esc` cancels edits/discussion first and then the whole ask. Resizing below the minimum viewport shows `Resize · Esc back/cancel` and ignores non-`Esc` input until restored.
- `Ask` never authorizes commands or approvals and matches the host's active approval policy.

## Candidate verification

Use Node 24 or newer, Python 3, Pi 1.7.0 on `PATH`, and a packed `@jackice/pi-ui` candidate. Set `PI_ASK_HOST_TYPES` to the installed Pi 1.7.0 `@earendil-works/pi-coding-agent` package directory. The script uses that installation for type-checking only and installs both candidate packages in a separate directory without Pi.

```sh
PI_ASK_HOST_TYPES=/path/to/pi-coding-agent \
PI_ASK_EXPORT=/tmp/pi-ask-session.html \
bash scripts/test-candidate.sh /path/to/pi-ui.tgz
```

Pi's HTML export sidebar can display the original tool arguments independently of the transcript renderer.
