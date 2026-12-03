# Pi Ask V1.1：G0 兼容性记录

P0 的 G0-01–08 宿主探针已通过；此结论不代表 A/B 产品门禁或发布验收通过。

## 环境

- 已安装 Pi 1.7.0，Node 25.9.0，Darwin arm64（Mac17,9），PTY `TERM=xterm-256color`。Pi 来自 Bun 全局安装，入口 SHA-256 `e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774`；该安装未归因于邻近的本地 Pi 原型工作树。
- pi-ui 0.9.3：`ed7166dbc7febbf54e837b670212f7aa9a20f4c7` 加已有未提交改动；当前 `pnpm-lock.yaml` SHA-256 `867c66dd3013f7ea2d982d0d2f374326518c51056949c6e4565595bc81c723fd`。
- pi-approval-gate：`50714b7699efdd0b854f783d96a8bde645dbb9c7`，基线干净；共存探针装载其实际 `index.ts`。OMP 本地参考源码：`1263bcd83293946b445e0561fc49a464366f0ead`。

## 门禁状态

| ID | 已取得证据 | 尚未验证 |
|---|---|---|
| G0-01 | strict 编译；生产 `openai-completions` 回环验证对象/枚举 schema、工具调用、结果和 `details.version: 1`；B11 参考 tokenizer 与 A/B 计数夹具已运行 | 正式候选包的 B11 计数属于发布门禁 |
| G0-02 | 真实 PTY 显示结构化 custom 组件；`requestRender()` 更新粘贴确认标记，`done` 后编辑器文字恢复 | — |
| G0-03 | Esc、打开前和活跃 Abort、晚到 done、退出与重载探针通过；公开命令上下文 `newSession()` 可在 inline custom 打开时触发宿主 `dispose()`，不调用 `done()` 即可从独立关闭分支结算，编辑器随后可输入 | 产品控制器的 lease 与竞态矩阵归 T06 |
| G0-04 | print/JSON/RPC、真实审批双序通过；实际 pi-subagents 前台 SDK 和后台分离进程，默认/显式加载共四场景，模型工具声明均仅含 `read`，强制 `ask` 被拒且回合结束 | — |
| G0-05 | 两种 call 路径均通过分片、等待、最终结果、展开、历史与 HTML 正文验证。100×24 的空 call 不节省行；简短 call 填入原有空行，后续卡片紧邻，不增加垂直占用 | 冻结 `renderShell: "self"` + 简短 call，详见下文 |
| G0-06 | `[` / `]` 到达，PageUp/PageDown 由宿主处理；40×12 缩窗回程后无框组件占第 3–8 行、两行底栏占第 9–10 行；已验证 CSI-u Ctrl+Enter 与独立 Tab/Enter，非 CSI-u 保存采用显式 Done 焦点 | 完整产品的键盘流程、实际底栏共存归 A14/A16/A18 |
| G0-07 | 两种静态扩展加载顺序下，固定模型调用均实际执行既有 ask，探针 ask 未打开；真实 TUI 中公开 `executeTool()` 拒绝 `model-only` ask，且 ask 不在该工具的可调用列表中 | — |
| G0-08 | 冻结迁移路径：保留结构化注入与当前独立纯键匹配；对照测试及启动基准迁入独立 fixture；Pi TUI 1.7.0 对照的 ApprovalView 定向测试 8/8 通过 | T02/T03 另验独立 fixture、tarball 和真实审批候选包 |

## 复现

在 `pi-ask` 根目录执行：

```sh
TERM=xterm-256color python3 evidence/g0/lifecycle.py
```

预期退出 0，输出 `cancelled (40, 12): PASS` 和 `aborted (80, 24): PASS`。后者的 `x` 是探针专用触发：调用公开 `toolCtx.abort()`，用来验证工具 signal 的取消传播，不是产品按键契约，也不证明 Ctrl+C 是 Pi 的中断键。


加载实际审批扩展，在隔离的 agent 配置使用 `always-ask`，仅尝试拒绝写入临时目录标记的命令：

```sh
TERM=xterm-256color python3 evidence/g0/lifecycle.py ../pi-approval-gate/index.ts
```

预期退出 0，两种调用顺序均观察到独立的审批提示、拒绝后的「command was not executed」、编辑器恢复和回合结束；临时目录未出现执行标记。探针不测试放行。

非交互隔离探针：

```sh
python3 evidence/g0/headless.py
```

预期 `print`、`json`、`rpc` 均 PASS。既有两组 PTY 对照命令见 `../dotfiles/docs/pi-ask/evidence/review-pi-1.7.0/README.md`，本轮复跑 `own`、`existing-first`、`existing-last`、`normal`、`reversed` 均 PASS。

生产适配器回环探针：`python3 evidence/g0/serialization.py`。固定模型 `g0-schema`，仅发送到临时 `127.0.0.1` 端口，凭据为公开测试字面量；需观察两次 `/v1/chat/completions` 请求与 `production adapter + tool result: PASS`。该探针故意静态注册工具以独立测试生产序列化，不用于证明非交互模式下的工具曝光策略。

## G0-05 决策记录：HTML 会话树不受工具 renderer 控制

从 `pi-ask` 根目录生成两份实际宿主导出：

```sh
TERM=xterm-256color G0_EXPORT_ARTIFACT=/tmp/pi-ask-g0-export.html python3 evidence/g0/lifecycle.py
TERM=xterm-256color G0_SHORT_CALL=1 G0_EXPORT_ARTIFACT=/tmp/pi-ask-g0-short.html python3 evidence/g0/lifecycle.py
```

两组 PTY 均观察到 compact/expanded 并成功执行 `/export`。浏览器可见 DOM：空 call 正文只有结果，简短 call 多一行调用标签，不重复题干；侧栏独立参数是已确认的已知限制。100×24 的终端实际光标坐标显示两条路径结果均占第 13–14 行，简短 call 占第 12 行且紧邻结果；空 call 没有节省一行。冻结 `renderShell: "self"` 加简短 call：只显示 `Ask`，不渲染参数，不追加补偿空白或重复标题；结果区由扩展选择单一边框。

## G0-06：默认翻页键由宿主消费

`lifecycle.py` 在 40×12 下逐个验证方向键、Tab/Shift+Tab、Home/End、Backspace/Delete、Enter、CSI-u Ctrl+Enter、Space、数字及 `n`/`?` 的原始输入。对 PageUp `ESC[5~` / PageDown `ESC[6~`，探针将每个键与随后送达的 `0` 连发，并验证组件记录的前一个事件仍然是 `?`，排除同帧重绘合并造成的假阴性。默认 Pi 1.7.0 inline custom 无法用这两个键实现 §4.1 的局部内容翻页。不得添加全局监听拦截；若无公开的局部输入路径，需维护者同意改用组件可收取的替代键，再按实际终端验证。

维护者已确认使用 `[` / `]` 局部翻页，实测两键原始字节 `5b` / `5d` 均到达。原段所述 PageUp/PageDown 不再阻断键位契约。

实际子 Agent：`node --experimental-import-meta-resolve evidence/g0/child.mjs ../pi-subagents`。真实前台 `createSdkRunBackend` 与后台 `startDetachedRun` + `detached-runner` 各测默认及显式装载；模型回调直接断言工具声明为 `read`，强制调用被拒；后台还检查工具错误正文 `Tool ask not found`。仅假模型，无模型网络，不修改 `pi-subagents`。

B11 参考夹具：`uv run --with tiktoken==0.12.0 python evidence/g0/serialization.py --token-baseline`。生产序列化适配器为 `openai-completions`，回环模型 ID 为 `g0-schema`，计数参考 GPT-4o 的 `o200k_base`。固定 system prompt、同一临时目录与工具集合；校验实际请求除了新增 ask 声明外完全一致。以 UTF-8、键排序、无额外空白的完整 JSON 作为 tokenizer 输入。本轮原始计数 A=717、B=811、差值 94；这是探针 schema 的参考结果，不是候选发布包的 B11 成绩或供应商账单。
