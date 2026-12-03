# 发布前只读评审交接（2026-12-03）

## 目标

核对当前 `main`（f8eb3ba）的验收矩阵与证据是否自洽、是否存在被高估的 PASS；确认发布前仍未关闭的风险。不重新实现、不修改文件。

## 范围

- `docs/acceptance.md` 的 A10、A11、A18、A19、A21、A23、A24、B04、B12、CI-01..03、DEP-01..03、REV-01..03、MAN-01/02
- `tests/pty/` 中新增夹具：`a10.py`、`a11.py`、`a18.py`、`resume.py`、`duplicate.py`、`session.py`、`b12.py`
- 证据：`evidence/p6/0.10.0/{a10,a11,a18,a21,a21-package,b12,resume,perf-reuse-b04.json.zst}`
- CI：`.github/workflows/acceptance.yml`、`scripts/ci.sh`、`ci/*.mjs`

## 计划依据

- Spec/Plan：`/Users/jackice/dev/src/github.com/jackice/dotfiles/docs/pi-ask/pi-ask-implementation-plan-v1.1.md`
- 仓库约束：`/Users/jackice/.omp/agent/AGENTS.md`
- 用户约束：先不发布；B12 使用 `openai-codex/gpt-6-luna`

## 实现摘要

- 新增真实宿主 PTY 夹具：同批双 ask、取消后命令/Ctrl+D、Bash/Write/Ask 共存、交互式 `--resume`、同名工具两序、真实审批隔离、真实供应商 B12。
- 矩阵更新：A10/A11/A18/A19/A21/A23/B04/B12 标记 PASS（各自子范围），A24 依据 B01–B12 全有样本标 PASS。
- 明确未做：MAN-01/02、DEP-03 真实 registry 权限、REV-01/REV-03 最终签署、`pi-ui 0.10.0` 发布后的组合复验。

## 验证证据

- `bash scripts/ci.sh test:pty` 本地 43 PASS（未含 b12，需真实 OAuth）
- `npm test` 66/66；`tsc --noEmit` 通过
- GitHub Actions run #21：check、coverage、test:pty 全绿
- B12 证据：`evidence/p6/0.10.0/b12/*.json`，模型 `openai-codex/gpt-6-luna`，三形状各一次 ask、submitted
- B04：`perf-reuse-b04.json.zst`，268 组，按脚本毫秒口径最大 P95 1.182 ms
- DEP-03 现状：本机 `npm whoami` 为 ENEEDAUTH；`@jackice/pi-ask` 在 registry 404；`@jackice/pi-ui` 最新 0.9.3

## 请重点质疑

1. 矩阵中的 PASS 是否有超出证据强度的表述（尤其 A18、A19、A24、B04、B12）。
2. `a11.py`、`a18.py`、`resume.py` 是否可能因固定时序/屏幕文本产生假通过。
3. B12 的用量是否确为供应商真实值，是否缺少“无额外工具调用”的证明。
4. CI 链接与提交是否匹配，CI 是否实际覆盖新增夹具。
5. 发布前置条件是否还有未列出的阻塞项。
