# Pi Ask V1.1 验收记录

**本地候选终审通过；GitHub Actions 全绿；V1 未签署，P5 未关闭。** 维护者允许 Ghostty/tmux 与供应商 B12 待验时继续本地候选验证，不豁免任何门禁。尚未发布。下表按计划 §7–11 记录：`PASS` 只覆盖该行所列层级与范围；缺少必需的已运行证据记 `NOT RUN`，不把现有测试定义、自动 PTY、工作流配置或回环计数当作实机/CI/供应商证据。

## 版本、证据与审阅范围

| 代号 | 被验证对象及记录 |
|---|---|
| **G** | P0 原始探针，不是产品候选。Pi 1.7.0、Node 25.9.0、Darwin arm64；pi-ui 0.9.3 工作树基线 `ed7166dbc7febbf54e837b670212f7aa9a20f4c7` 加本地改动；Pi、审批、参考实现及锁文件标识见 [G0 兼容记录](compatibility.md#环境)。 |
| **C** | 本地候选：`pi-ui@0.10.0` SHA-256 `f42b627c8a6ea7e3e9c8201cd2b07e1a9b19efae61c998a62f0eb9788550775e`；`pi-ask@0.1.0` SHA-256 `44b950f1f9cde1346577361023ad21aaeb8e6d234b89d8e7fa491a8387f794bb`，普通依赖 `^0.10.0`。[归档](../evidence/p6/0.10.0/artifacts/)；Pi 1.7.0、Node 25.9.0、Darwin arm64；Pi CLI SHA-256 `e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774`。以下命令的 `pi` 应来自该隔离安装（归档运行使用 `/tmp/pi-ask-host.MF2JzY/node_modules/.bin/pi`）。归档哈希不是 Git commit 或可重建性证明；源码追溯单列。 |
| **S** | 源码测试定位；没有与 C 双包 SHA 绑定的逐例日志时，只用它定位复跑或说明历史回归，不据此填 C 的 `PASS`。 |
| **M** | 性能/Token 重采样：[`evidence/p6/0.10.0/`](../evidence/p6/0.10.0/) 中 `perf-*`、`token.json`。样本判定与产物/源码追溯分开；样本文件本身未逐项内嵌双包 SHA。P5 的 `final-perf-*`、`token.json` 与旧 `0.9.3` 安装记录只供历史对照。 |

审阅简称仅表示实际范围，不表示签署整行：**R-spec** `P6Spec`（旧候选规格/发布门禁，指出阻断，非最终签署）；**R-deps** `ReviewPiUiIsolation`（P1 独立依赖与 fixture 的静态检查）；**R-core** `ReviewAskState` / `ReviewAskControl`（状态与控制器）；**R-host** `ReviewHostP4` / `ReviewHistoryP4`（宿主与历史）；**R-sec** `P5Security`（T14 安全）；**R-art** `ArtifactEvidenceReview`（固定归档、依赖、安装与回滚；性能仅核对已留证范围）；**R-app** `ApprovalEvidenceReview`（真实审批替换及六项补测）。`—` 表示未见该行独立签署；审阅不是运行结果。

## G0 宿主探针

以下 `PASS` 均据 G 的原始[门禁记录与复现](compatibility.md#门禁状态)，不是 C 的重新验收。

| ID | 期望 | 实际与复现/证据（G） | 结论 / 审阅 |
|---|---|---|---|
| G0-01 | 对象 schema 编译、实际注册/执行、参数、signal 和结果 details 可传递；生产序列化可用 | `python3 evidence/g0/serialization.py`：生产 `openai-completions` 回环两次请求，对象/枚举及 `details.version: 1` 通过；signal 见 G0-03。 | PASS / — |
| G0-02 | 无 pi-tui import 的结构化 custom 组件能渲染、收键、重绘、结束并恢复编辑器 | `TERM=xterm-256color python3 evidence/g0/lifecycle.py`：真实 PTY 收到粘贴确认标记、公开 `requestRender()` 更新，`done` 后恢复旧编辑器。 | PASS / — |
| G0-03 | 前后 Abort、Esc、宿主关闭/退出、晚回调不挂起、不留 UI | 同 `lifecycle.py`：Esc、Abort、晚 `done`、宿主 dispose 和退出探针通过；运行中 `/new`、`/reload` 被宿主拒绝，先 Abort 再成功执行，公开 `newSession()` 另证实活跃 UI 的 dispose 分支。 | PASS / — |
| G0-04 | 仅交互 TUI 持有焦点；非交互和实际子 Agent 不暴露 ask；与审批串行持有交互 | `headless.py` 的 print/JSON/RPC 三组；`node --experimental-import-meta-resolve evidence/g0/child.mjs ../pi-subagents` 前台/后台默认与显式装载均仅声明 `read`、强制问答被拒；`lifecycle.py ../pi-approval-gate/index.ts` 两序拒绝且编辑器恢复。 | PASS / — |
| G0-05 | 核对 partial、结束、展开、历史与 HTML，正文不重复题干，边框/间距明确 | [两路实际导出](compatibility.md#g0-05-决策记录html-会话树不受工具-renderer-控制)；100×24 简短 call 填入原有行，结果仍第 13–14 行，正文无重复；冻结 `renderShell: "self"` + 简短 call。HTML 侧栏仍由 Pi 显示原参数。 | PASS / — |
| G0-06 | 公开按键、粘贴和尺寸契约可用，小窗可降级 | `lifecycle.py`：40×12 及回程、原始按键与 CSI-u Ctrl+Enter；PageUp/PageDown 被宿主消费，维护者确认改用已收到的 `[`/`]`；非 CSI-u 使用 Done 焦点。 | PASS / — |
| G0-07 | 两种静态同名次序的既有工具获调用；模型可用，嵌套不可用 | [G0 对照命令](compatibility.md#复现)：`existing-first`/`existing-last` 均执行既有 ask；公开 `executeTool()` 拒绝 `model-only`，其他工具清单不含探针 ask。 | PASS / — |
| G0-08 | 完成生产引用/manifest 盘点，确认 ApprovalView 可迁移 | [G0 迁移决策](compatibility.md#门禁状态)：保留结构化注入与独立键匹配，对照测试/基准迁独立 fixture，Pi TUI 1.7.0 对照 8/8。候选产物及实际审批另见 DEP 与 APP。 | PASS / R-deps（后续隔离审查） |

## A01–A24 产品验收

复跑定位：从 `pi-ask/` 构建相应工作树后，用 `node --test --test-name-pattern=Axx tests/unit/*.test.mjs`（测试名含 ID）或 `python3 tests/pty/controller.py`（T06 专用真实宿主夹具，不是产品交互全覆盖）。产品入口用 `PI_ASK_TEST_ENTRY=/path/to/installed/pi-ask/dist/index.js PI_ASK_EXPORT=/tmp/pi-ask-export.html python3 tests/pty/product.py`；固定 `submit/cancel/small` 加重启导出，分别预期选 PostgreSQL、Esc 取消、20×8 不挂载及重启找回答案。[候选安装证据](../evidence/p6/0.10.0/raw/)与[性能 PTY](../evidence/p6/0.10.0/perf-pty.json)是不同夹具。

| ID | 期望 | 实际、证据或待补复跑 | 结论 / 审阅 |
|---|---|---|---|
| A01 | 推荐不预选；显式单选 Enter 返回正确 label，一次结果 | 安装候选的 `acceptance.py single`：初始焦点在推荐项但未选中，Enter 后模型恰好收到一次 `{"q0":{"selected":["Beta"]}}`；[证据](../evidence/p6/0.10.0/acceptance/run.txt)。S 的 `state` A01 同向。 | PASS（Unit + 候选 PTY） / R-core、R-art | C 正式安装帧与 [`session.jsonl`](../evidence/p6/0.10.0/raw/session.jsonl) 记录单选 Blue 后返回一次；S 的 `schema`/`state` A01 明确核对推荐默认不选，但未见同 C 的该项逐例日志。 | NOT RUN / R-core、R-art（各自子范围） |
| A02 | 多选可切换或取消、Other 独立、按索引排序无重复，空集不提交 | `acceptance.py multi` 键盘选中 A/B 后按索引返回；`other` 独立返回 `other`；空集拒绝由 S `state`/`result` 断言，未见候选 PTY 空集用例。 | PASS（Unit + 候选 PTY，空集见 Unit） / R-core | S `state`/`result` A02 断言 Other、备注和索引；M 的 `note` 确认多选带备注结果。无 Other/空集错误的产品 PTY 终态证据。 | NOT RUN / R-core |
| A03 | 多题切换保留草稿、Review 返回修改、确认后一次完整结果 | `acceptance.py three` 三题（单选/多选/文本）逐题确认，Review 后提交，模型一次收到完整答案；[证据](../evidence/p6/0.10.0/acceptance/run.txt)。 | PASS（候选 PTY） / R-core、R-host | S `state` A03、`host` A05/A16 有回访及更改；M 的 `three` 有三题结果，未留产品 PTY Review 返回修改并提交的完整记录。 | NOT RUN / R-core、R-host |
| A04 | 缺答或非法编辑定位错误，UI 留存且无成功结果 | `acceptance.py unanswered` 空集 Enter 显示 “Answer this question first.” 且面板保持；`blanktext` 空白保存显示 “Enter a non-blank answer.” 并留在编辑态；`badedit` 含 bidi 的粘贴被拒绝、错误可见且未插入；三条路径最终仅取消，模型未收到成功结果。[证据](../evidence/p6/0.10.0/acceptance/run.txt) | PASS（Unit + 候选 PTY） / R-core、R-host | S `result`/`state` A04 校验缺答、未选备注与首个未答；M `perf-pty.json` 记录错误帧；未留非法编辑整条 PTY 判定。 | NOT RUN / R-core |
| A05 | Unicode/LF 原义、备注绑到选项，取消保留旧值 | `acceptance.py text` 在编辑态粘贴 emoji ZWJ、LF 后经 Ctrl+Enter 保存，模型收到原文；`note` 将备注绑定到所选 A；取消编辑保留旧值见 S `state`/`host`。 | PASS（Unit + 候选 PTY） / R-core、R-host | S `result`/`state` A05 及 `host` 键盘夹具；M `note` 核对备注结果。缺同一样本在真实 PTY 的 Unicode/LF 和取消编辑证据。 | NOT RUN / R-core、R-host |
| A06 | 仅显式发送讨论文字，不夹带草稿、不另发消息 | `acceptance.py discuss` 保存讨论后仅显式 Send Discuss 才返回 `{"status":"discuss","text":"讨论内容"}`，未带任何选项草稿；模型每轮只有一次工具结果。 | PASS（候选 PTY） / R-core、R-host | S `state`/`host` A06 覆盖保存/发送分离和取消；M 有 Discuss 帧，没有真实产品 PTY 发出讨论后的模型请求断言。 | NOT RUN / R-core、R-host |
| A07 | 0/1/8/9 题、非法/重复 ID/label、无效索引和未知字段；参数及结果 32767/32768/32769 UTF-8 字节（含转义），超限可继续编辑 | `bash scripts/ci.sh coverage` 的核心测试通过，覆盖这组输入/结果边界、嵌套字段错误路径及超限后编辑；见 [Ask 覆盖率原始输出](../evidence/p6/0.10.0/ci-ask-coverage.txt) 与 SRC-01 对应源码。 | PASS（本地单测） / R-core（历史审查范围） |
| A08 | ESC/OSC52/OSC8/APC/C0/C1/bidi、原型及深对象不注入、不抛出；固定种子 fuzz | `tests/unit/fuzz.test.mjs` 以固定种子跑 10,000 个非法/边界参数、10,000 份随机答案、1,000 份损坏历史与 10,000 层深对象，均不抛出且成功结果/输出无控制序列；S `state` 有 10,000 步随机 action；候选 PTY `badedit` 拒绝 bidi 粘贴。 | PASS（Unit + fuzz + 候选 PTY） / R-sec |
| A09 | 打开前后、factory、编辑/Review 及提交竞态取消，无残留/默认答案 | 候选 PTY：`cancel-edit` 在编辑态 Esc 回到题目、再 Esc 取消；`cancel-review` 在 Review Esc 取消；`unanswered` 在首题取消。Abort、factory 前后与提交竞态由真实 Pi 控制器 PTY（`controller.py` 的 abort/factory-abort/host-dispose）与 S `controller` A09 覆盖；模型均未收到草稿。 | PASS（Unit + 两套真实 PTY） / R-core、R-host | C 产品 Esc、G 宿主 Abort/重置已留证；T06 `controller.py` 有 `abort/factory-abort/host-dispose`，S `controller` A09 有编辑、Review、提交竞态断言；缺该矩阵与 C 一起的运行记录。 | NOT RUN / R-core |
| A10 | 同批两个 ask 依序；重入 busy；ask/Bash 双序焦点唯一且恢复 | `a10.py`：同一批次两个 `ask` 调用依次显示 Q1、Q2，各自确认后模型按序收到 First2、Second1（`evidence/p6/0.10.0/a10`）。C `coexist` 保留 ask/Bash 双序取消、Bash 未执行与编辑器恢复；S `controller` A10 覆盖重入 busy。 | PASS（自动化 + 本地共存）/ R-core、R-host |
| A11 | `/new`、resume、fork、reload、quit；活跃时应取消且旧回调无效；宿主禁止则记录并在 Abort 后重做 | 候选 PTY：活跃时 `/reload`、`/new`、`/quit` 被问答接收；`acceptance.py` 的 `quit-gate` 验证 `/quit` 正常退出（Pi 1.7.0 注册并有该命令）；`session.py` 覆盖 `--session`/`--fork`；`resume.py` 覆盖交互式 `--resume`；`a11.py` 在 Esc 取消后 `/reload`、`/new` 成功并以 Ctrl+D 退出，证据仅在断言与退出成功后写入。旧回调无效由 S `controller`/`registration` 覆盖。 | PASS（自动化）/ R-core、R-host | `wait_exit` 已改为限时且必须退出码 0。 |
| A12 | custom throw/reject、render throw、重复 done、晚回调不崩、不误提交，能恢复或明确隔离 | S `controller`/`host` A12 断言 show 前后抛错、重复/晚到 done、渲染/读取异常、关闭失败隔离；`controller.py` 在真实 Pi 上验证宿主主动 dispose 与晚到事件；`registration` 验证重置后可恢复。真实宿主 factory 注入异常未单独构造。 | PASS（Unit + 适配层 + 真实 Pi dispose） / R-core、R-host |
| A13 | print/RPC/JSON 不等待；实际子 Agent 无工具声明，显式装载也拒绝；嵌套不可调 | `tests/pty/headless.py` 以候选入口跑 print/JSON/RPC：ask 未注册、强制调用返回 not found、无面板，均退出 0；`child-product.mjs` 在真实 `pi-subagents` SDK 前台显式装载候选后，模型工具声明仅 `read`、强制 ask 被拒；G0 另证默认子 Agent 与嵌套拒绝。 | PASS（自动化） / R-host |
| A14 | ui-state/layout/theme：0/1/2 列与规定宽高合法；焦点、推荐、勾选可区分，缩窗恢复；透明/深浅/plain 无双边框 | 组件测试覆盖 0/1/2 宽度、plain 主题；新增语义色与 `setTheme` 失效断言；候选 PTY `resize` 在 100×32 编辑草稿，缩到 20×8 显示 “Resize · Esc cancel”，恢复后草稿仍在并提交；既有 20×8 拒绝与四尺寸高度 0 变化。透明/深浅实机主题与 Ghostty 像素未跑。 | PASS（自动化子集） / R-host |
| A15 | 中文、CJK、ZWJ/变体选择符/组合符按 grapheme 编辑；同样本 Review/历史/JSON 一致 | 候选 PTY `unicode` 输入中文、ZWJ 家庭、组合音标与变体选择符，Backspace 删除完整 grapheme 后继续输入并提交，模型收到精确原文；S `state`/`host` 覆盖 grapheme 光标与拒绝半个字符；历史持久化同值见 A17。真实中文 IME 候选窗未测。 | PASS（自动化子集） / R-core、R-host |
| A16 | 全程键盘，Other/Note/Discuss 保存不提交，长描述可读，编辑不误触命令，自定义宿主键无冲突 | 候选 PTY 覆盖数字选择、Space 切换、`n` 备注、`?` Discuss、Enter/Next/Review、Esc 编辑/Review、`[`/`]` 翻页（长题可读、翻页不误选）、Ctrl+Enter 保存与 reload/new/quit 归属；S `host` 覆盖 Tab/Shift+Tab、Home/End、Backspace/Delete、粘贴原子性。自定义宿主键位与实机 IME 未跑。 | PASS（自动化子集） / R-host |
| A17 | ui-result/terminal/frames：compact/expanded、七终态、坏/冲突元数据降级，重启与 HTML 正文无重复、全部题有摘要 | S `history` 覆盖 partial、compact/expanded、七终态与损坏/冲突降级；`tests/pty/history.py` 在真实 Pi 持久化八题全选答案，重启后卡片可见且 JSONL 保留全部答案，Discuss/Cancelled 重启卡片正确；此前产品导出经浏览器确认正文题干仅一次。真实历史的 unavailable/busy/invalid/failed 未构造。 | PASS（Unit + 真实重启；四终态未实机） / R-host |
| A18 | 与 Bash/Read/Write 卡片、pi-prompt、todo 及真实审批并列时焦点、底栏与审批行为不变 | `a18.py` 在真实 gate 同装下只证明 Bash→Write→Ask 顺序渲染与 Ask 后焦点恢复；C `coexist` 补充 Read/Write/todo/审批退出；pi-prompt 未同装，审批面板未在 a18 中触发（由 A21 覆盖）。 | PASS（Bash/Write/Ask 结构 + 焦点）；pi-prompt NOT RUN / — | a18 带 gate 仅本地，CI 版本无 gate。 |
| A19 | 无 Pi 加载 UI 所有入口；两包无 peer；Ask 正常解析同候选 UI，无直接 pi-tui import/打包；CI 重验 | `ci/check-deps.mjs` 校验源码与声明仅允许 `@jackice/pi-ui` 及类型边界宿主导入；`ci/pack-smoke.mjs` 在冻结安装中断言两包无 peer、Ask 依赖仅 UI、全部 UI 导出可在无宿主进程导入、Ask 解析到同一 UI；两者在 [CI run #19](https://github.com/jackice/pi-ask/actions/runs/47076131241) 的 check 与 test:pty 中通过。 | PASS（CI + 本地）/ R-deps、R-art |
| A20 | 1000 次混合结束后 lease/listener/view 清零、无未处理 rejection，渲染资源及成本合格 | `perf-gc.json` 的 10×100 次混合关闭后 listener/view/lease 计数为零、堆增量 93,200 B；`perf-history.json` 以候选 UI 跑 64 组常用历史 fixture（1/3 题、七终态、compact/expanded、80/120，冷热各 100 预热 + 1000 样本），全部 P95 远低于 2 ms。 | PASS（GC + 历史基准） / — |
| A21 | Ask 回答不授权命令，不触发 spec/plan 批准 | 源码、候选组合、发布后组合与 gate 0.2.2 去重组合均先提交 Ask，再强制危险 `bash`；真实 gate 弹审批，Esc 拒绝后命令未执行、结果错误。发布后 registry 组合（`pi-ask@0.1.0` + `pi-approval-gate@0.2.2`）通过，`evidence/p6/0.10.0/{a21-package,a21-registry,release,release-gate-0.2.2}`。 | PASS（授权隔离；含发布后组合）/ R-sec、R-app | “不触发 spec/plan 批准”无独立探针，按部分覆盖。 |
| A22 | 两 tarball 走 Pi 正式项目安装、问答、卸载/reload，消费者不受影响并可回滚 | 发布后从 registry 安装 `pi-ask@0.1.0`+`pi-ui@0.10.0`+gate 0.2.0，运行 product submit/cancel/20×8 全部 PASS；卸载后包不可解析（`release/uninstall.txt`）。reload 与 Prompt 回退沿用早前 C 证据。 | PASS（registry 安装/卸载 + 本地 reload）/ R-art | 卸载后未在同一 PTY 内重载验证，依赖早前证据。 |
| A23 | 只注册一次；静态同名两序实际归属及诊断；主模型可调用、嵌套拒绝 | `duplicate.py` 在 CI 覆盖候选/既有两序，均由既有扩展执行；`child-product.mjs` 仅本地运行并只留一行 PASS，未进 CI，也未保存工具声明输出。 | PASS（同名两序）/ R-host；嵌套半边 NOT RUN | A13 的嵌套结论同受此限制。 |
| A24 | B01–B12 全部达标并有原始数据/统计方法 | B04 268 组最大 P95 1.182 ms；B12 三形状均已提交且仅一次 `ask`，用量为宿主记录。其余 B01–B11 有样本或实测。 | PASS（样本；B12 用量为宿主记录）/ R-art | 供应商账单值与 B12 渲染重复性不在本项证据内。 |

## B01–B12 性能与 Token

以下实测值取自 **M**；[采样及复算方法](../evidence/p5/perf-report.md#采样和限制)（该页数字是历史样本）。冷启动 AB/BA 各为新 OS 进程，A 载 UI 基线，B 加 Ask；延迟为 nearest-rank P95；RSS 在 ready 后约 2 秒配对采样；组件每 fixture 预热 100 次、计时 1000 次；PTY 以同步帧判定，不是屏幕像素延迟。复跑准备见[命令模板](../evidence/p5/perf-report.md#复现)，改用 C 的归档和锁定 Pi；若脚本从源码重建 Ask，须另外核对产物 SHA，不等同直接测试归档。

| ID | 期望 | M 实测及复现/证据 | 结论 / 审阅 |
|---|---|---|---|
| B01 | ready P95 差 B−A ≤20 ms | 50 对，−1.406 ms；[`perf-cold.json`](../evidence/p6/0.10.0/perf-cold.json)，`perf_pty.py cold`。 | PASS（样本） / R-art |
| B02 | 空闲 RSS 配对中位增量 ≤5 MiB | +1.992 MiB；配对 P95 +8.359 MiB 是报告值、非门限；[`perf-rss.json`](../evidence/p6/0.10.0/perf-rss.json)，`perf_pty.py rss`。 | PASS（样本） / R-art |
| B03 | 已校验参数到组件首帧 P95 ≤10 ms | 中英 8 组最大 0.211 ms；[`perf-component.json.zst`](../evidence/p6/0.10.0/perf-component.json.zst)，`perf-component.mjs layout`。 | PASS（样本） / — |
| B04 | §8.1 稳态常用每组 ≤2 ms、极限 ≤10 ms，活跃及历史冷/热分开 | `perf-reuse-b04.json.zst`：268 组，覆盖常用/极限活跃、常用/极限历史冷热与六种非成功终态；最大 P95 1.182 ms，无超限（`evidence/p6/0.10.0/perf-reuse-b04.json.zst`）。 | PASS（复用夹具）/ — |
| B05 | PTY 写键至正确帧 P95 ≤16 ms | 313 次，11.298 ms（尺寸最差 11.462 ms）；[`perf-pty.json`](../evidence/p6/0.10.0/perf-pty.json) `stats.keys`，`perf_pty.py keys`。 | PASS（样本） / R-art |
| B06 | 初始化至完整 PTY 首帧 P95 ≤50 ms，不含模型 | 24 次，18.806 ms（尺寸最差 19.656 ms）；同 `stats.init`。 | PASS（样本） / R-art |
| B07 | 强制 GC 后堆增量 ≤2 MiB，末五批相邻差不全为正 | +93,200 B；−2664 / +25816 / −5360 / +3232 B；[`perf-gc.json`](../evidence/p6/0.10.0/perf-gc.json)，`node --expose-gc --unhandled-rejections=strict scripts/perf-component.mjs gc ...`。 | PASS（样本） / R-art |
| B08 | 稳态空闲中本扩展 timer/HTTP listener/子进程为 0 | 60 秒、B 组五次采样归因均为零；[`perf-idle.json`](../evidence/p6/0.10.0/perf-idle.json)，`perf_pty.py idle`。 | PASS（样本） / — |
| B09 | 同尺寸切题/选项/编辑/Review/Discuss/错误/滚动高度变化 0 | `perf-pty.json` 的 `observed_heights` 和 `stats.height`：40×12、80×24、120×40、240×60 分别 6/18/20/20 行、各自不变。 | PASS（样本） / — |
| B10 | 额外模型调用及问题文件中转为 0 | `perf-pty.json` 的 `routes`：28 次 Ask、56 次正常回环请求，新增文件 0；配合 B08 的归因采样，未观察到扩展 FS 资源。非任意原生 I/O 系统调用审计。 | PASS（样本） / — |
| B11 | 固定生产序列化 A/B 的 hello 增量 ≤450 token（含工具 schema/提示） | [`token.json`](../evidence/p6/0.10.0/token.json) `hello`：A 718、B 914、+196；除新增 Ask 声明外请求一致。 | PASS（回环） / R-art |
| B12 | 单题 3 选项、3 题各 4 选项、多选加备注；无额外工具调用；实际供应商 input/output/cache 用量留证 | `b12.py` 用真实 `openai-codex/gpt-6-luna` 三次会话，逐场景断言结果 JSON：single `db=[Alpha]`，three `q1..q3=[One]`，note `tags=[Alpha,Beta]` 且 Beta 备注 `note`；`call_names == ["ask"]`，assistant `provider/model` 从会话读取并归档，usage 为宿主 session 记录（非供应商账单）。证据含 ANSI、参数、结果与用量（`evidence/p6/0.10.0/b12`）。 | PASS（形状 + 宿主用量）/ R-art | 题干/选项不重复由 A17 渲染测试覆盖，不在 B12 重测；usage 不能等同于供应商账单。 |

回环复现：`uv run --with tiktoken==0.12.0 python scripts/token-bench.py /path/to/installed/pi-ask/dist/index.js /tmp/pi-ask-token.json`。固定生产 adapter `openai-completions`，GPT-4o `o200k_base` 计完整规范化 JSON，不是供应商账单。实测 B12 需在获准的供应商环境用相同三个 fixture，固定模型、system、工具与缓存状态，保存脱敏请求、结果和返回 usage 的 input/output/cache 字段。

## CI、依赖、审批和签署

| ID | 期望 | 实际与复现/证据 | 结论 / 审阅 |
|---|---|---|---|
| CI-01 | 两仓冻结安装、严格类型、unit/integration、build；pi-ui 原测试及独立兼容 fixture 不降格 | GitHub Actions 按 `ubuntu-latest` 运行通过：[pi-ask Acceptance run 47076131241](https://github.com/jackice/pi-ask/actions/runs/47076131241) 的 `check`、`coverage`、`test:pty` 全绿；[pi-ui Compatibility run 47053496258](https://github.com/jackice/pi-ui/actions/runs/47053496258) 全绿。对应提交 `pi-ask 3e8c1c0a`、`pi-ui 6debdac8`。 | PASS / — |
| CI-02 | CI 依赖边界、pack smoke、Linux 真实 Pi PTY；统一测试入口 | 同一 [Actions run](https://github.com/jackice/pi-ask/actions/runs/47076131241) 在 Ubuntu 上完成依赖边界、无宿主 pack smoke 与真实 Pi 1.7.0 PTY：控制器/产品 9 项及新增的单选、多选、Other、备注、Unicode 文本、Discuss、三题 Review、错误定位、编辑/Review 取消及 reload/new/quit 归属共 15 个场景及 fuzz、无界面、恢复/分叉、同名归属、取消后命令、卡片共存与恢复选择器、持久化历史重启检查全部通过；候选缺失或哈希不符会使 job 失败。 | PASS / — |
| CI-03 | 核心行 ≥95%、分支 ≥90%；UI/适配器行 ≥85%、分支 ≥80% | [Ask 本地日志](../evidence/p6/0.10.0/ci-ask-coverage.txt) 核心 97.96% / 97.36%，适配器 97.40% / 86.03%；[UI](../evidence/p6/0.10.0/ci-ui-coverage.txt) 98.42% / 92.41%。Actions 的 `coverage` job 同一门限通过。 | PASS / — |
| DEP-01 | 两份 packed manifest 无 peer；UI 无 Pi 下全公开入口可导入；Ask 无 pi-tui direct/dev/runtime 边界污染 | C：独立终审核对两个归档、Ask 宿主仅类型引用、无第二套宿主时 UI 全入口导入证据。复核输入为两个[归档](../evidence/p6/0.10.0/artifacts/)，可 `tar -xOf <tgz> package/package.json` 后在无 Pi 的临时 npm 项目安装、导入 manifest 的各 `exports`。 | PASS（本地） / R-deps、R-art |
| DEP-02 | Ask 按普通依赖解析同 SHA UI，实际消费者替换前后路径可定位 | `pi-approval-gate@0.2.2` 将依赖升为 `@jackice/pi-ui ^0.10.0`；干净安装 `pi-ask@0.1.0` + `gate@0.2.2` 只保留一份顶层 UI 0.10.0，Ask 与 gate 解析同一路径（`release-gate-0.2.2/{npm-ls.json,resolved.json}`）。 | PASS（单一 UI 副本）/ R-deps | 0.2.1 及更早仍会拉 0.4.2，须使用 0.2.2+。 |
| DEP-03 | 全栈旧消费者分别验证原版和替换版，记录实际解析；发布前核对公共 npm 名称/权限与包内容 | `pi-ui@0.10.0`、`pi-ask@0.1.0` 均已发布；真实 HOME 下 `npm whoami=jackice`；registry 安装解析与卸载已验证。全栈替换仍只有 Prompt/gate 证据。 | NOT RUN（全栈替换）/ R-spec、R-art | 名称/权限与安装已核对；缺旧消费者逐个替换记录。 |
| APP-01 | 用真实发布 gate 而非 mock 面板；从 gate 入口实际解析候选 UI，进程同装候选 Ask | [`approval-review/provenance.json`](../evidence/p6/0.10.0/approval-review/provenance.json) 锁定 C、Pi 及 `pi-approval-gate@0.2.0` SHA-256 `8343c5d385f96721beffe1c52452d056e651377ff5e82afb20dfccd0c376cdd9`，含 `resolved_gate_ui`。 | PASS（本地替换） / R-app |
| APP-02 | Esc、提前 Enter、明确确认、超时、宿主 Abort、翻页逐条核对授权、执行数及编辑器恢复 | [`approval-review/`](../evidence/p6/0.10.0/approval-review/) 的 `escape` 拒绝、`unarmed` 提前 Enter 保持面板后二次操作拒绝、`allow` 执行恰一次且下一次仍审批、`timeout`/`abort` 未执行、`scroll` PageDown/PageUp 后拒绝；每案有输入、帧、结果及进程/标记证据。早期 `approval/` 不含最终补测；旧依赖未跑同一套面板案例，不声明全面等价。 | PASS（本地六项） / R-app |
| REV-01 | 独立规格与质量/安全审查，P1 ApprovalView 隔离单审，所有 blocker/high 关闭才签署 | R-spec 指出版本冲突、审批候选和 §11 等缺口；版本已改用 C；R-sec 四项经定向回归处理，R-deps 单审隔离；Linux CI、依赖替换、人工与完整追溯证据不能用审查替代。 | NOT RUN（全量签署） / R-spec、R-deps、R-sec |
| REV-02 | T16 对相同 SHA 的本地产物、安装与审批做独立终审 | R-art 复核归档、实际解析和本地安装/回滚；R-app 重审 `unarmed` 后关闭提前 Enter 的高风险证据缺口。对应 APP-01/02、DEP-01/02、A22。 | PASS（本地终审） / R-art、R-app |
| SRC-01 | 固定源码与构建依赖，从空目录重建两份原归档 | [源码追溯与复现](../evidence/p6/0.10.0/source-provenance.md)，[重建输出](../evidence/p6/0.10.0/source-rebuild.txt)：`pi-ui` 提交 `1c5e2414…` 与 `pi-ask` 提交 `60179744…` 经 `git archive` 导出后重建，两份 tarball 均与原件逐字节相同。本地提交未推送。 | PASS（本地提交重建） / — |
| REV-03 | §11 完整签署：全部门禁通过，双候选有源码追溯，获授权后才可发布 | 两个包已按用户指示在签署前发布；MAN-01/02 已闭合（含粘贴与自动化子集偏差），但 DEP-03 全栈替换与最终独立评审尚未完成。 | NOT SIGNED / — | 待 DEP-03 与 REV-01/REV-03 终审。 |
| MAN-01 | macOS Ghostty + tmux，真实 IME、缩放、焦点、审批和恢复 | 真实 Ghostty+tmux：中文 IME 文本正常（候选窗定位由 `pi-ui@0.10.1` 的 `CURSOR_MARKER` 修复，硬件光标落在插入点）；emoji 按宿主限制改用 bracketed paste，提交结果精确为 `兼容旧数据👨‍👩‍👧‍👦`（`man-01/result.json`）。60/120 列缩放、提交后输入 `focus-ok`、`deny` 审批面板 Esc 拒绝（无 `man-marker`）、`/reload` 后历史仍可见均有 pane 证据。 | PASS（括号内偏差）/ — | Pi 1.7/1.8 自定义组件键入非 BMP 会变成 U+FFFD；MAN-01 的 emoji 走粘贴路径，已在清单记录。 |
| MAN-02 | 实机透明/普通主题和 8 问分片压力帧，卡片与底栏共存 | 真实 Ghostty：8 题各 4 选项与长描述，Q1–Q8/Review 与 1/8 指示正常；`1`+`→` 逐题作答，Review 后 Tab×8 + Enter 提交，摘要列出 8 题答案。tmux 会话缩到 60 列与恢复、Esc 取消后直接输入 `after-cancel` 均留证。默认主题与 `Catppuccin Mocha` + `background-opacity=0.85` 各留截图，颜色差异可见。 | PASS（自动化子集）/ — | 透明度在纯色背景上差异不明显；“闪动”无法由静帧判定。 |

Ask 从仓库根目录用 `bash scripts/ci.sh <入口>`：`test`、`typecheck`、`build`、`test:integration`、`test:pty`、`check:deps`、`coverage`。`check` 组合类型、构建、依赖和无宿主包验收；`bench` 转发 PTY 性能参数，使用 `uv` 及固定 `pyte` 版本，参数可用 `bench --help` 查看。基准不挂在共享 CI。

UI 保留 `pnpm typecheck`、`pnpm test`、`pnpm test:compat` 和 `pnpm build`。先用 `pnpm install --frozen-lockfile` 安装根锁，再用 `pnpm --dir compatibility install --frozen-lockfile` 安装兼容 fixture。覆盖率另用 `pnpm --dir scripts/coverage-fixture install --frozen-lockfile --ignore-scripts` 和 `bash scripts/test-ask-coverage.sh`；无宿主打包检查用 `bash scripts/pack-smoke.sh`。

审批替换复现（从 `pi-ask/`，输出目录须不存在）：

```sh
inputs=$(mktemp -d)
npm pack --ignore-scripts --pack-destination "$inputs" \
  https://registry.npmjs.org/@jackice/pi-approval-gate/-/pi-approval-gate-0.2.0.tgz
uv run --no-project --with pyte==0.8.2 python scripts/test-approval.py \
  /path/to/pi-1.7.0/node_modules/.bin/pi \
  "$inputs/jackice-pi-approval-gate-0.2.0.tgz" "$inputs/approval"
```

A22 复现用 `uv run --no-project --with pyte==0.8.2 python scripts/test-install.py "$pi" "$out" "$ask" "$ui" "$prompt" "$old_ui" "$width"`；`$out` 须不存在，后五个参数的版本/哈希见 [`raw/artifacts.json`](../evidence/p6/0.10.0/raw/artifacts.json)。预期输出 `T15 / A22: exact local install, interactive ask, uninstall/reload, rollback and native history PASS`。
---

# Pi Ask UI/UX V1.0 验收记录（2026-12-30）

状态：本地候选 `@jackice/pi-ui@0.11.9` + `@jackice/pi-ask@0.1.3` 的单元、类型、边界、打包、真实 Pi 1.7.0/1.9.1 PTY、tmux 结构、ask-pad 0/1 与性能采样通过；独立评审 P0=0、P1=0（发现项已关闭）。**2026-12-30 已推送 GitHub、发布 npm 并接入生产（见下方“发布与生产接入”）；未执行真实 Ghostty GUI/IME/透明主题人工验收、供应商 B12 和本轮 B01/B02 cold/RSS 复采样。** 上述未执行项中的真实 Ghostty 默认/Catppuccin 截图、B12、B01/B02 已由 0.1.4 章节补齐；真实 IME 候选窗仍未自动化（见文末“真实宿主反馈修复与补齐验收”）。上文 V1.1 记录保留为历史证据。

## 版本、候选与证据

| 项目 | 记录 |
|---|---|
| 计划基线 | `dotfiles/docs/pi-ask/pi-ask-ui-ux-refinement-implementation-plan-v1.0.md` |
| pi-ask 源码 | 基线 `b45860e837d2f47d9a93f944e7ae9459bdb0a2fc`；实现提交 `08142d3be074c48e5eaa38bafcbbbab62ce4d987`；候选版本 0.1.3，生产依赖 `@jackice/pi-ui ^0.11.9` |
| pi-ui 源码 | 基线 `731eb5d0e9cf31a3b9200a9064012554571c9f0e`；实现提交 `bd4b17364cc0dce01062dc62a3b0f87d316a7464`；候选版本 0.11.9 |
| pi-ask 候选归档 | [`jackice-pi-ask-0.1.3.tgz`](../evidence/ux-v1.0/artifacts/jackice-pi-ask-0.1.3.tgz) SHA-256 `29fde9f86ccb605adae472de82c8134677b21d851aace554ccb1b4bb9cdbd244` |
| pi-ui 候选归档 | [`jackice-pi-ui-0.11.9.tgz`](../evidence/ux-v1.0/artifacts/jackice-pi-ui-0.11.9.tgz) SHA-256 `c31add03e12745172b71b16e86e4b7ca65774ee2d384e1915ef7eea537ea4587` |
| 环境 | Darwin arm64、Node v25.9.0、Pi 1.7.0（CI/候选隔离安装）与 Pi 1.9.1（`/Users/jackice/.bun/bin/pi`，隔离 HOME + wrapper 预置 `radiusIntroShown` 跳过首次 Radius 引导弹窗） |
| 候选哈希清单 | [`candidate-sha256.txt`](../evidence/ux-v1.0/candidate-sha256.txt) |

## 执行命令与结果

| 命令 / 范围 | 结果 | 证据 |
|---|---|---|
| pi-ui `npm run typecheck`、`npm test`、`npm run test:compat`、`npm run build` | PASS；391 单测、71 兼容测试 | 本轮执行日志 |
| pi-ask `npm run typecheck`、`npm test` | PASS；78 单测 | 本轮执行输出 |
| `bash scripts/ci.sh check` | PASS；模板检查、构建、依赖边界、无宿主 pack smoke 与全部 pi-ui exports | [`ci-check.txt`](../evidence/ux-v1.0/ci-check.txt) |
| `bash scripts/ci.sh coverage` | PASS；核心 97.51% 行 / 87.84% 分支，适配器门限通过 | [`ci-coverage.txt`](../evidence/ux-v1.0/ci-coverage.txt) |
| `bash scripts/ci.sh test:pty`（Pi 1.7.0，候选 tarball 隔离安装） | PASS；controller/headless/product/acceptance（新增 `review-edit`、`review-missing`）/history/session/duplicate/a11/a18/resume/a10 | [`ci-test-pty.txt`](../evidence/ux-v1.0/ci-test-pty.txt) |
| 精确候选 tarball 安装（Pi 1.7.0） | PASS；product、acceptance（含新增 Review 场景）、history | [`final-candidate-1.7.0.txt`](../evidence/ux-v1.0/final-candidate-1.7.0.txt)、[`pty-1.7.0/`](../evidence/ux-v1.0/pty-1.7.0/) |
| Pi 1.9.1 隔离安装 + `radiusIntroShown` wrapper | PASS；controller/headless/product/acceptance/history/session/duplicate/a11/a18/resume/a10 | [`pi-1.9.1-pty.txt`](../evidence/ux-v1.0/pi-1.9.1-pty.txt)、[`wrapper`](../evidence/ux-v1.0/pi-1.9.1-wrapper-pi.sh) |
| `python3 tests/pty/man_tmux.py`（Pi 1.7.0 候选，真实 tmux 80×24） | PASS；Ask 卡片、`Enter submit` 与提交可见 | [`tmux-1.7.0.txt`](../evidence/ux-v1.0/tmux-1.7.0.txt)、[`tmux-card.txt`](../evidence/ux-v1.0/tmux-1.7.0/tmux-card.txt) |
| `uv run --no-project --with pyte==0.8.2 python tests/pty/ask-pad.py` | PASS；outputPad 0/1 前导空格 0/1 | [`ask-pad.txt`](../evidence/ux-v1.0/ask-pad.txt) |
| 1/3/8 题与 40×12 帧 | PASS；无 `Go to`，1/3/8 Review 标题显示 `answered`，正常/窄窗帧留存 | [`frames-1-3-8.txt`](../evidence/ux-v1.0/frames-1-3-8.txt) |
| 性能（见下表） | PASS；B03/B04/B05/B06/B07/B08/B09 | 见下 |

## 性能样本（Pi 1.7.0 + 候选 tarball，同一环境）

| 指标 | 实测 / 门限 | 证据 |
|---|---|---|
| B03/B09 组件布局与高度 | 76 fixtures，failed 0；四尺寸高度固定 | [`perf-component-layout.json`](../evidence/ux-v1.0/perf-component-layout.json) |
| B04 活跃/历史复用 | 268 组，worst p95 `1.531 ms`（limit 10 ms） | [`perf-reuse-b04.json.zst`](../evidence/ux-v1.0/perf-reuse-b04.json.zst) |
| B05 PTY 键入到正确帧 | 313 次，p95 `11.405 ms`（≤16 ms） | [`perf-pty-keys.json`](../evidence/ux-v1.0/perf-pty-keys.json) |
| B06 初始化到完整首帧 | 24 次，p95 `21.155 ms`（≤50 ms） | 同上 |
| B07 清理与堆 | 10×100 次混合后 delta `108,088 B`（≤2 MiB），末五批相邻差 `[7976,23392,-5360,2800]`；pass | [`perf-component-gc.json`](../evidence/ux-v1.0/perf-component-gc.json) |
| B08 空闲资源 | 60 秒 A/B 采样无扩展 timer/listener 残留，pass | [`perf-pty-idle.json`](../evidence/ux-v1.0/perf-pty-idle.json) |
| B09 同尺寸高度 | `perf-pty-keys.json` 的 `height.pass=true`；各尺寸固定行数 | [`perf-pty-keys.json`](../evidence/ux-v1.0/perf-pty-keys.json) |

未重跑：B01/B02 cold/RSS 采样；B12 真实供应商；真实 Ghostty GUI 截图、硬件光标与 IME 候选窗人工验收；透明 Catppuccin 实机主题观感。以上不宣称通过。

## UX01–UX18 对照

| ID | 结论 | 证据摘要 |
|---|---|---|
| UX01 / A14 | PASS | `frames-1-3-8.txt` 无 `Go to`；state/host/pi-ui 单题无 1/1、多题只读进度、唯一主操作；8 题无逐题跳转行 |
| UX02 / A01/A16 | PASS | state A01/U01/U02 + host U02/U05 + Pi PTY `single`/`keys`；Tab 一步主操作、Shift+Tab 返回 |
| UX03 / A02 | PASS | state A02/A05、host 多选/备注、PTY `multi`/`note`/`other`；空集 required、重复数字不反选 |
| UX04 / A03 | PASS | state A03/U01 + host A16 空 header、真实 ←/→；PTY `three`/`review-edit`/`review-missing` |
| UX05 / A03 | PASS | state Review 初始聚焦首个未答、Tab→Submit、显式 Enter；host/PTY 覆盖不默认 Submit |
| UX06 / A03 | PASS | state U01（单/多选/Text/Note/Other/Discuss 保持标记）、host A05/A16、PTY `review-edit`/`review-missing` 修改确认回 Review 原题 |
| UX07 / A04 | PASS | state U01/U05；PTY `review-missing` 跳过 Q2 后 Submit 定位 Q2，修复回 Review，再显式 Submit |
| UX08 / A05 | PASS | state U02 + host U02/U08（非焦点 Note 行、`n add/edit note`、不可见首键只 reveal）；PTY `note`/`keys` |
| UX09 / A05 | PASS | state A02/A05/U02、host U09 Remove Other 可见/可聚焦与提交保余项、PTY `other` |
| UX10 / A06 | PASS | state A06、host A06/A21、PTY `discuss`；保存与发送分离、重复 Enter 不发送 |
| UX11 / A15/A16 | PASS（unit/PTY）；Mac IME NOT RUN | state A08/A15/A16、host A08/A15/A16、PTY `unicode`/`text`；真实中文 IME/Kitty 实机未跑 |
| UX12 / A14/B09 | PASS | pi-ui 0/1/2 列、20×8、四尺寸固定高度；host A14 resize 新提示；PTY `resize`/`paging` |
| UX13 / A14/A16 | PASS（unit/snapshot）；实机主题 NOT RUN | pi-ui 主题契约/快照/安全清洗；plain/semantic tone 测试；透明 Catppuccin Ghostty 实机未跑 |
| UX14 / A16 | PASS | host A16 翻页首键 reveal、U08 `n` reveal、state；PTY `paging` |
| UX15 / A10–A12/A20 | PASS | controller/host 关闭与异常隔离测试、PTY controller/a10/a11/session/resume、B07 清理 pass |
| UX16 / A17/A18/A21 | PASS（自动化）；实机 NOT RUN | history/session/product PTY、a18 共存、ask-pad outputPad 0/1（见 `ask-pad.txt`）；静态历史不受 AskView 改动，审批真实面板沿用历史证据 |
| UX17 / A19/A22/A23 | PASS | `ci.sh check` pack smoke、headless/duplicate PTY；候选安装与卸载沿用 `test-install.py` 未改；无 peer/宿主机运行时依赖 |
| UX18 / A20/A24/B04/B05/B07/B08/B09 | PASS（性能子集）；B01/B02/B12 NOT RUN | 见性能表；折行缓存仍为 2，缓存/主题复用断言通过 |

## 独立评审与关闭

- 独立只读 reviewer：**P0 = 0，P1 = 2，P2 = 2，P3 = 3**；评审范围覆盖两仓库实现、测试、CI/脚本与计划边界，未发现不可达焦点、误提交、`returnToReview` 泄漏、`viewModel` 复用过期或 VM 字段破坏。
- P1-1（`scripts/ci.sh` 未复制 CHANGELOG 导致 pack-smoke 失败）：已修 `scripts/ci.sh:25` 与 `scripts/test-candidate.sh:14`；复跑 `ci.sh check`、`ci.sh test:pty` PASS（见上方日志）。
- P1-2（新候选 tarball 被全局 `*.tgz` 忽略，干净检出缺失）：已在 `.gitignore` 增加两个候选包的 negation；两 tarball 现随本提交纳入，`candidate-sha256.txt` 校验一致。
- P2-3（题干折行仅续行可见时导航槽重复预览）：`views/ask.ts` 改为仅题干整行滚出视窗才显示预览；新增 ask-view 回归测试。
- P2-4（64 列也触发帮助全量缩写）：紧凑缩写现在只在终端 `width < 64` 启用；64 列保留完整含义，新增 ask-view 回归测试。
- P3-1（40 列多行编辑帮助首/次行）：主行填充改为不满宽即换行，40 列现输出 `Ctrl+Enter save · Esc discard` / `Tab Done · Enter newline`，新增断言。
- P3-2（Remove Other 用例未断言提交保留余项）：host U09 改为提交并断言 `{ selected: ['SQLite'] }`。
- P3-3（验收文档缺口）：本节补齐 UX01–UX18 与证据索引；P0/P1 关闭证据为上述最终 `ci.sh` 日志、候选 tarball 安装日志与 pi-ui 391 测试。

## 发布与生产接入（2026-12-30 UTC）

- GitHub：`pi-ui` `develop` 推送至 `bd4b17364cc0dce01062dc62a3b0f87d316a7464`；`pi-ask` `main` 推送至 `83749e28d6e1476a05227077bcf38252374e73ab`（验收记录更新随后续 docs 提交推送）。
- npm 发布（`--tag latest`，精确发布已验收候选 tarball；registry `dist.integrity` 与本地候选一致）：
  - `@jackice/pi-ui@0.11.9`，发布时间 `2026-12-30T02:01:43.527Z`，tarball `https://registry.npmjs.org/@jackice/pi-ui/-/pi-ui-0.11.9.tgz`，integrity `sha512-FH4LI6DJXZmeyTwCCvZnGtm7p0zt+T7hu/IGwJznecCIXbr7pIrws/aUd6282A8Us+uRny66e5E/e+aau9/QrQ==`；`latest` 指向 0.11.9。
  - `@jackice/pi-ask@0.1.3`，发布时间 `2026-12-30T02:02:42.198Z`，tarball `https://registry.npmjs.org/@jackice/pi-ask/-/pi-ask-0.1.3.tgz`，integrity `sha512-MxMynDFcfLqM8sYADXUw2Xbi581pEOuy/Cf8qmYx832QTi2muTe9qJKnrj03gXbi1K56dg3/z/czb/TCIxWFcg==`，依赖 `@jackice/pi-ui ^0.11.9`；`latest` 指向 0.1.3。
- 生产接入：执行 `pi update npm:@jackice/pi-ask`（Pi 1.9.1，真实 `~/.pi/agent/npm` 配置），结果 `0.1.2 -> 0.1.3`，生产 `node_modules` 解析为 `@jackice/pi-ask@0.1.3` + `@jackice/pi-ui@0.11.9`；`pi list` 仍列出全部既有扩展，`npm ls --depth=0` 无 invalid/missing；生产锁记录两条 registry tarball。
- 生产入口复验（`PI_ASK_TEST_ENTRY=~/.pi/agent/npm/node_modules/@jackice/pi-ask/dist/index.js`，Pi 1.9.1 隔离 PTY）：`product.py`（submit/cancel/20×8）PASS；`acceptance.py three other note text review-edit review-missing` PASS。
- 回滚：先 `npm dist-tag add @jackice/pi-ui@0.11.8 latest` 与 `npm dist-tag add @jackice/pi-ask@0.1.2 latest`，再在 `~/.pi/agent/npm` 成对安装 `@jackice/pi-ui@0.11.8` + `@jackice/pi-ask@0.1.2`（并恢复 package.json 对应范围），避免 `^0.11.9` 单边回退失配。
- 未随发布变化的 NOT RUN 项：真实 Ghostty GUI/IME/透明主题人工验收、供应商 B12、B01/B02 cold/RSS。

## 候选安装与回滚

```sh
# 在隔离目录安装候选（不安装 pi-ui/pi-tui 作为 peer）
npm install --ignore-scripts --no-audit --no-fund \
  ./jackice-pi-ui-0.11.9.tgz ./jackice-pi-ask-0.1.3.tgz
# 核对解析与哈希
shasum -a 256 jackice-pi-ui-0.11.9.tgz jackice-pi-ask-0.1.3.tgz
```

回滚：记录当前生产解析版本后，成对恢复到已验证的上一发布组合 `@jackice/pi-ask@0.1.2` + `@jackice/pi-ui@0.11.8`；旧 Session 历史与 `details.version=1` 不变，无需迁移或清理配置。若只回退 pi-ask 会出现 `^0.11.9` 依赖不满足，禁止单边回滚新 pi-ask。本次已在维护者授权下 push、发布 npm 并执行生产 `pi update`。

---

# 真实宿主反馈修复与补齐验收（2026-12-30）

触发：生产真实 Ghostty 截图确认两行帮助视觉顺序与规范相反（低优先级 `Space toggle · ? discuss` 显示在首行，主提示 `Enter next · Esc cancel ...` 在次行）。根因是 `AskView.paintFrame` 将主提示放在底栏、次级/错误行放在正文末行；40/窄窗及错误状态均受影响。

## 修复与候选

| 项目 | 记录 |
|---|---|
| 修复提交 | pi-ui `257eb60cad73858f70874848c0edda51ed0ee7d0`；pi-ask `7f927f69d49cad69e92bd32cbe5dc029f4bddf55` |
| 行为 | 两行帮助首行显示主提示，次行显示次级提示；有错误时首行主提示保留、次行显示 `Error:`；仍固定两行 chrome |
| pi-ui 候选 | `@jackice/pi-ui@0.11.10`，tarball SHA-256 `268a7c80914ae2b1bdc989828cee188647db8b4328060d53af083844a9f4df33`，integrity `sha512-H8cjtmPXwoiualsH9W143VBpnA+kqTYH3A8Ug6Aj90Rs+HpqzfYJGGMXe4bo8uJ0XpNQZ8K7UPyk+LsuMUXAKA==` |
| pi-ask 候选 | `@jackice/pi-ask@0.1.4`，tarball SHA-256 `5310a97e5ebf3b12350bd43a43dda12b7d3083a607620ffec55103ec40a35008`，依赖 `@jackice/pi-ui ^0.11.10`，integrity `sha512-7SE5eLuOZ7RjOX7ksEr93HmTl/eQHGE+4tESkW0yBgveX2vlqQKC0ajk3s1x5eOCwALIB3tzSUaTx5oe7fO4wA==` |
| npm 发布 | pi-ui `0.11.10` `2026-12-30T02:49:32.864Z`；pi-ask `0.1.4` `2026-12-30T02:53:02.268Z`；两者 `latest` 已更新（[`candidate-sha256-0.1.4.txt`](../evidence/ux-v1.0/candidate-sha256-0.1.4.txt)） |
| 生产接入 | `pi update npm:@jackice/pi-ask`：`0.1.3 -> 0.1.4`，生产解析 `@jackice/pi-ask@0.1.4` + `@jackice/pi-ui@0.11.10`；`npm ls --depth=0` 无 invalid/missing |

## 回归与证据

| 项目 | 结果 | 证据 |
|---|---|---|
| pi-ui `typecheck` / `test` / `test:compat` / `build` | PASS；393 单测（新增两行顺序、错误第二行断言）、71 兼容 | 本轮执行输出 |
| pi-ask `typecheck` / `test` / `ci.sh check` / `coverage` / `test:pty` | PASS；78 单测 + 候选 0.11.10 全门禁（Pi 1.7.0） | [`ci-check-0.1.4.txt`](../evidence/ux-v1.0/ci-check-0.1.4.txt)、[`ci-coverage-0.1.4.txt`](../evidence/ux-v1.0/ci-coverage-0.1.4.txt)、[`ci-test-pty-0.1.4.txt`](../evidence/ux-v1.0/ci-test-pty-0.1.4.txt) |
| Pi 1.9.1 候选安装全 PTY | PASS；controller/headless/product/acceptance/history/session/duplicate/a11/a18/resume/a10 | [`pi-1.9.1-pty-0.1.4.txt`](../evidence/ux-v1.0/pi-1.9.1-pty-0.1.4.txt) |
| 真实 Ghostty + tmux | PASS；8 题默认主题与 Catppuccin Mocha + `background-opacity=0.85`，Q1、活跃窄窗（60×30）、Review、Done、取消后焦点恢复截图；活跃窄窗两行帮助已为主提示在前、次行 `Tab action · 1–5 select · Space toggle · ? discuss` | [`man-ghostty-0.1.4/`](../evidence/ux-v1.0/man-ghostty-0.1.4/)（14 文件） |
| 生产入口真实 Ghostty + PTY | PASS；`product.py`、`acceptance.py three/other/note/text/review-edit/review-missing`、`man_ghostty.py` 全部通过 | [`prod-entry-0.1.4.txt`](../evidence/ux-v1.0/prod-entry-0.1.4.txt)、[`man-ghostty-production-0.1.4.txt`](../evidence/ux-v1.0/man-ghostty-production-0.1.4.txt) |
| B12 真实供应商 | PASS；`openai-codex/gpt-6-luna` 三形状各仅一次 `ask`，结果与期望一致；宿主 usage 见证据（single 1312/51 + 79/7，缓存 1309；three 1338/145 + 190/7，缓存 1335；note 1305/47 + 90/7，缓存 1302）；运行需保留系统代理环境变量 | [`b12-0.1.4/`](../evidence/ux-v1.0/b12-0.1.4/)（json + ansi） |
| B01 冷启动 | PASS；50 对 A/B/Pi，ready P95 差 `-0.406 ms`（≤20 ms） | [`perf-cold-0.1.4.json`](../evidence/ux-v1.0/perf-cold-0.1.4.json) |
| B02 空闲 RSS | PASS；50 对 + 10 参考，配对中位增量 `+2.797 MiB`（≤5 MiB），P95 `+7.922 MiB` | [`perf-rss-0.1.4.json`](../evidence/ux-v1.0/perf-rss-0.1.4.json) |
| B03 布局 | PASS；76 fixtures / 0 failed | [`perf-component-layout-0.1.4.json`](../evidence/ux-v1.0/perf-component-layout-0.1.4.json) |
| B04 复用 | PASS；268 组，worst P95 `1.518 ms`（limit 10 ms） | [`perf-reuse-b04-0.1.4.json.zst`](../evidence/ux-v1.0/perf-reuse-b04-0.1.4.json.zst) |
| B05/B06/B09 PTY | PASS；键入 313 次 P95 `11.561 ms`，首帧 24 次 P95 `22.272 ms`，四尺寸高度固定 | [`perf-pty-keys-0.1.4.json`](../evidence/ux-v1.0/perf-pty-keys-0.1.4.json) |
| B07 清理与堆 | PASS；10×100 后 delta `108,184 B`，末五批 `[5944,25424,-5360,2800]` | [`perf-component-gc-0.1.4.json`](../evidence/ux-v1.0/perf-component-gc-0.1.4.json) |
| B08 空闲 | PASS；60 秒扩展资源归因零 | [`perf-pty-idle-0.1.4.json`](../evidence/ux-v1.0/perf-pty-idle-0.1.4.json) |

`scripts/perf_pty.py` 的活跃区域识别已适配“主提示在首行”，`region()` 在最后两行查找 `Esc cancel/discard/back`；修复后 keys/idle 复跑通过。

## 仍未自动化的真实人工项

- 真实 macOS 中文输入法候选窗上屏（CJK/emoji/组合符通过现有真实字符输入与粘贴/PTY 覆盖，但候选窗视觉与硬件光标未在 Ghostty 自动脚本中驱动）。
- 真实 Ghostty 中同时开启 pi-approval-gate 等全部生产扩展的审批拒绝/恢复路径（`a18`/`a21`/旧 MAN-01 证据与本次生产 PTY 已覆盖授权隔离；本轮未在 Ghostty GUI 自动重跑全部扩展面板）。
- 静态截图无法判定“无持续闪动”。

## 回滚

成对恢复 `@jackice/pi-ask@0.1.3` + `@jackice/pi-ui@0.11.9`（或更早已验证的 `0.1.2` + `0.11.8`）；先更新 `latest` dist-tag，再在生产 `~/.pi/agent/npm` 重新安装配对版本并恢复依赖范围，避免 `^0.11.10` 单边回退失配。

---

# 默认高度优化（2026-12-30）

- 背景：80×24 下单题正文视口使用 14 行，简单问题留下较多空白。保持同尺寸高度稳定前提下，将 `AskView` 默认内容视口上限 `MAX_CONTENT_ROWS` 从 16 收紧为 10。
- 尺寸变化：40×12 保持内容 2 行 / 总高 6；80×24 内容 14 → 10、总高 18 → 14；120×40 与 240×60 内容 16 → 10、总高 20 → 14。
- 代码提交：pi-ui `9b1c90d`（含 RED 失败测试与 contentRows 回归）与 `b793359`（版本/changelog）；pi-ask `5816611`（候选升级、paging 场景适配、证据）。
- 候选与发布：
  - `@jackice/pi-ui@0.11.11`，tarball SHA-256 `5cc63f07b0e8a772c1a25269f1bb828c98bb85fbcc5deaed7708d5157331fa14`，integrity `sha512-FZdpilkuBVmwEhofMP3HjNE1hS1ePNTt1qtLq821p16JGojXw8TKKZwT06wAGMHJru7LlzScRTUyJxefOuWg4A==`，发布时间 `2026-12-30T03:28:33.466Z`。
  - `@jackice/pi-ask@0.1.5`，tarball SHA-256 `4df8e32e893bdedb9e916042b2c94395c3fd5ec35d124b29f56d38b053f6df9d`，依赖 `@jackice/pi-ui ^0.11.11`，integrity `sha512-qssNkEvTAwliRKyePKzskPdDnyAhZjHcaMr3pjhK7WFkolutRN6uH24hbGSGPHnAhSFRmF1WcB/flikiKQpcVA==`，发布时间 `2026-12-30T03:33:04.873Z`。
- 生产接入：`pi update npm:@jackice/pi-ask` 由 0.1.4 升至 0.1.5；生产解析 `@jackice/pi-ask@0.1.5` + `@jackice/pi-ui@0.11.11`，`npm ls --depth=0` 无 invalid/missing，生产 dist 中 `MAX_CONTENT_ROWS = 10`。
- 验证：
  - pi-ui：typecheck / build PASS，394 单测、71 兼容测试 PASS。

  - pi-ask：78 单测、`ci.sh check`、`ci.sh coverage`、`ci.sh test:pty` 全部 PASS（Pi 1.7.0 候选）。
  - 适配 `tests/pty/acceptance.py` `paging` 场景：10 行视口初始自动跟随选项区，改为先确认 `DESC_END` 可见，再以 `[`/`]` 往返验证 `DESC_01` 与 `DESC_END`。
  - 生产入口复验：`product.py`、`acceptance.py paging review-edit review-missing`、`man_ghostty.py` 全部 PASS；默认主题与 Catppuccin 0.85 的 14 行帧截图归档于 `evidence/ux-v1.0/man-ghostty-0.1.5/`。
- 证据：`evidence/ux-v1.0/candidate-sha256-0.1.5.txt`、`ci-check-0.1.5.txt`、`ci-coverage-0.1.5.txt`、`ci-test-pty-0.1.5.txt`、`prod-entry-0.1.5.txt`、`man-ghostty-production-0.1.5.txt`。
- 回滚：成对恢复 `@jackice/pi-ask@0.1.4` + `@jackice/pi-ui@0.11.10`（更高层回退 `0.1.3` + `0.11.9`）。
