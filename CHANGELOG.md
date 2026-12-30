# Changelog

## 0.1.5 - 2026-12-30

- Requires `@jackice/pi-ui` `^0.11.11` so the live Ask panel uses a 10-row content viewport cap (80×24 frame 18 → 14 lines) while keeping height stable.
- Update candidate verification to pi-ui `0.11.11`.

## 0.1.4 - 2026-12-30

- Requires `@jackice/pi-ui` `^0.11.10` so two-line help displays primary actions first and secondary hints or errors second.
- Update candidate verification to pi-ui `0.11.10`.

## 0.1.3 - 2026-12-30

- Streamlined the Ask UI/UX: removed per-question `Go to`/`Go to Review` rows and the standalone Note focus rows, made the top progress bar read-only, and reduced Tab groups to the answer area, the single primary action, and `Remove Other` (only when present).
- Review now opens on the first unanswered question (or Q1) and never pre-focuses Submit. Confirming a question reached from Review returns to Review at that question, and missing answers are located one at a time without implicit submission.
- Choice notes render as non-focusable `Note:` rows; `n` only acts on a selected option, and hidden focus is revealed before editing. `Tab` reaches the primary action in one step from any answer row; `Shift+Tab` returns.
- Help text is derived from focus and state, compacts to two lines at 40 columns, hides `[ ] page` when content fits, and is replaced by errors on the second line when needed.
- Requires `@jackice/pi-ui` `^0.11.9`.
