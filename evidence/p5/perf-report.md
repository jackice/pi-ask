# T13 — §8 性能与压力（B01–B10）

## 环境和版本

- Apple M5 Pro（Mac17,9，48 GiB）；macOS 26.7.3（25G342，Darwin 25.6.0 arm64）；Node v25.9.0（V8 14.1，libuv 1.51）；Pi 1.7.0 安装包独立于全局 Pi，CLI SHA-256 `e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774`。
- 真实 Pi 用 OS PTY，`TERM=xterm-256color`；Python 3.12.13 + `pyte==0.8.2` 重建终端字符栅格。所有正式 Pi 样本显式 `--offline --no-session -ne --agent-dir <临时目录>`，不加载全局扩展，不使用真实模型凭据。安装、打包不计时。
- pi-ui `0.9.3` tarball SHA-256 `ef6a3ccfbc03a58eec517e5f5bf35510fe97977a8e92895727b2aba0f562b8a1`；工作树基线 `ed7166dbc7febbf54e837b670212f7aa9a20f4c7` 加本地候选改动。pi-ui `pnpm-lock.yaml` SHA-256 `c90c34c6e99ba5e07985cbbcb16d10472c1a276a5528c6be55ba54075f9074f0`。
- 正式证据用安全改动**后** pi-ask `0.1.0` tarball SHA-256 `ab1136e544c7d79575ef028858504df9a5e8ed58057867774ef70b80573a0ef1`（该仓库当时无 HEAD；本地打包源码与当前 `src/` 比对一致）。早期样本使用 `14770ea0318007e61bf8bb82062c5db91ad4f81622cfb3f6a1969f6eef982d56`，`history.ts`、`host.ts`、`schema.ts` 与正式包不同，仅作调试，不计入门禁。未关闭宿主更新网络的冷启动/RSS 样本也已排除。

## 结果

| 门禁 | 观察 | 原始数据 |
|---|---|---|
| B01 冷启 | **PASS**：50 对按 AB/BA 交替；A median/P95 **148.50/188.60 ms**，B **150.27/181.77 ms**，Pi 无扩展参考 **137.79/148.37 ms**（50 次）。B − A P95 **−6.83 ms**，门限 ≤20 ms。负值不证明加装扩展会提速。 | [`perf-cold.json`](perf-cold.json) |
| B02 RSS | **PASS**：50 对，Pi 参考 10 次。A median/P95 **140,904/141,648 KiB**，B **143,240/144,144 KiB**，Pi **133,816/134,208 KiB**。配对增量 median **+2.266 MiB**（门限 ≤5），P95 **+6.953 MiB**（报告值，不是门限）；采样完成在 ready 后 2003.5–2017.7 ms。 | [`perf-rss.json`](perf-rss.json) |
| B03 首次组件 render | **PASS**：8 个英/中 fixture，各 100 预热 + 1000 样本；最大 P95 **0.201 ms**（8×8，参数 32,327 B，40×12），门限 ≤10 ms。已校验参数至真实适配器首帧组件返回，含初始化、VM 和首次布局，不含模型、PTY 或参数校验。 | [`perf-component.json.zst`](perf-component.json.zst) |
| B04 稳态组件 render | **PASS**：复用 pi-ui 原 268 组，常用/极限最大 P95 **0.017/1.220 ms**；候选再补 68 组，常用/极限最大 P95 **0.028/0.677 ms**（补测最大结果 32,338 B）。所有 fixture 各 100 预热 + 1000 样本；分别判定 ≤2/10 ms；历史冷/热、compact/expanded、状态与宽度分开，不与活跃组件混算。 | [`perf-b04-existing.json.zst`](perf-b04-existing.json.zst)、[`perf-component.json.zst`](perf-component.json.zst) |
| B05 真实 PTY 按键 | **PASS**：313 次有效动作，整体 P95 **11.320 ms**，四尺寸最差 P95 **11.573 ms**，门限 ≤16 ms。 | [`perf-pty.json`](perf-pty.json) |
| B06 真实 PTY 首帧 | **PASS**：24 次，整体 P95 **20.809 ms**，四尺寸最差 P95 **22.717 ms**，门限 ≤50 ms。用公开 `tool_call` 钩子记录宿主接到完整参数、执行前的 `hrtime`；含宿主调度、问答初始化和 PTY I/O，不含模型。 | [`perf-pty.json`](perf-pty.json) |
| B07 强制 GC/A20 | **PASS**：10×100，heapUsed 6,530,576 → 6,606,592 B，增量 **76,016 B（0.073 MiB）**，末五批四个相邻差值 **−2,496 / +25,816 / −5,360 / +2,488 B**。逐轮检查监听器和已关闭 view；同一 surface 反复拿到 lease，末批再确认可重开；strict rejection 模式。源码原 A20 定向 1/1 PASS（1,008 次）。 | [`perf-gc.json`](perf-gc.json) |
| B08 活动资源 | **PASS**：真实 Pi 已提交一次 ask 后，B 组约 0/15/30/45/60 s 的 5 次快照中，可归因于候选扩展的 timer、网络/HTTP listener、子进程均 **0**，创建计数也为 0。A 启动及 B 首个采样的宿主自身资源单列；后续 `getActiveResourcesInfo()` 仅 3 个 `TTYWrap`。 | [`perf-idle.json`](perf-idle.json) |
| B09 固定高度 | **PASS**：337 个活跃同步帧，40×12 / 80×24 / 120×40 / 240×60 的交互区分别 **6/18/20/20** 行，同尺寸变化 **0**。涵盖焦点、勾选、错误、切题、Review、Other 编辑／输入／放弃、Discuss、滚动。各尺寸第一轮逐帧节选与所有测量行数均保留。 | [`perf-pty.json`](perf-pty.json) |
| B10 模型/文件中转 | **PASS**：实际假 provider 流计数，24 次取消、4 次提交；28 次 `ask` 共 56 次正常宿主模型请求（每轮发工具、接结果各 1 次），额外 **0**。隔离项目＋agent 目录未新增文件；候选产物 runtime imports 和直接 I/O API 静态扫描无题目中转路径。 | [`perf-pty.json`](perf-pty.json)、[`perf-io-audit.txt`](perf-io-audit.txt) |

## 采样和限制

- A = 加载已清理候选 pi-ui 的中性测试扩展，B = A + 候选 pi-ask；其他扩展集合均为空，第三组是无任何扩展的同一 Pi。支持用重复 `--extension` 做其他固定装载组合；本表不外推到整个用户扩展栈。冷启动是新 OS 进程，未清 OS 文件缓存。ready = 同一同步帧内原生编辑分隔线和 CWD 页脚；RSS 是 ready 后至少 2 s 的 `ps -o rss=` KiB（原始数据也保留采样完成时偏移），不是堆。延迟统一 nearest-rank P95，RSS 配对差以该对 B − A 计算。
- B04 既有基准只改临时副本的三个 import 指向安装后的候选包，未改原 fixture/计时；原 pi-ui `scripts/ask-bench.ts` SHA-256 `83549c1801c70e5e2dca62ded1a80fb6156e28490b68b349d1ffd9d669b8c910`。补测以生产适配器处理焦点、选择与编辑再计 `render()`，含 render 内部同步 VM 布局；测试数据装配、注入主题、按键处理不计入组件渲染计时。B07 是真实控制器/适配器/AskView + 最小结构化 custom 宿主边界，不是 1000 次 Pi 进程。每批两次全 GC 与事件循环栅栏；覆盖提交、取消、Abort、宿主 dispose、挂载前和挂载后失败，计数是逐轮断言，不是原生 PID/RSS 泄漏证明。
- B05 从键写入前到接收到可重建正确状态的 Pi 同步结束标记；按屏幕内容核对焦点／状态／错误／编辑文本，非 `write()` 返回或仅匹配面板标题。B06 所用时钟在本机为 Node `hrtime` 与 Python `CLOCK_MONOTONIC_RAW`，逐条校验初始化点位于 prompt 写入和首帧之间。B09 用 Ask 标题和测试底栏 `PERF_HOST_BELOW` 的行坐标，要求帮助行完整，中间失去边界会记零行并失败。该 PTY 数据不是 Ghostty 实际像素延迟、闪动或 macOS IME 的人工签署。
- B08 独立跑，`async_hooks` 按 `@jackice/pi-ask` / `@jackice/pi-ui` 安装路径栈及已追踪父资源归因，并交叉记录进程公有活跃类型；用同路径的独立 Timeout 正例验证归因规则，不在正式进程植入计时器。归因覆盖这些 Node 资源类型与采样窗口，不是任意原生资源的系统调用审计。B10 目录前后差无法单独排除快照之间创建后删除的文件；与产物静态审查及 B08 的扩展 FS 资源计数合用。没有真实 LLM 调用和账单，本报告不评价 B11/B12 或其它发布门禁。

## 复现

从 `pi-ask/` 运行；`${pi}` 和 `${PI_ASK_HOST_TYPES}` 指向同一个隔离安装的 Pi 1.7.0，`${ui}` 指向上述 tarball。每项脚本按门槛返回退出码，原始样本非服务端计时；RSS 的串行稳定等待约四分钟，应后台运行，不与另一次冷启动同时采样。

```sh
work=$(mktemp -d)
export PI_ASK_HOST_TYPES=/path/to/pi-1.7.0/node_modules/@earendil-works/pi-coding-agent
pi=/path/to/pi-1.7.0/node_modules/.bin/pi
ui=/path/to/jackice-pi-ui-0.9.3.tgz
bash scripts/perf-prepare.sh "$ui" "$work/candidate"
install="$work/candidate/install"

for mode in cold rss keys idle; do
  refs=50; [ "$mode" != rss ] || refs=10
  PYTHONDONTWRITEBYTECODE=1 uv run --no-project --with pyte==0.8.2 python \
    scripts/perf_pty.py "$mode" "$install" --pi "$pi" \
    --pairs 50 --reference "$refs" --output "$work/perf-$mode.json"
done
node --expose-gc --unhandled-rejections=strict scripts/perf-component.mjs gc "$install" "$work/perf-gc.json"
node --test --test-name-pattern=A20 tests/unit/controller.test.mjs
node scripts/perf-component.mjs layout "$install" "$work/perf-component.json"
zstd -q -T1 -c "$work/perf-component.json" > "$work/perf-component.json.zst"
bash scripts/perf-reuse-b04.sh "$install" ../pi-ui "$work/perf-b04-existing.json.zst"
```

复算：`jq '{groups,delta,pass}' evidence/p5/perf-{cold,rss}.json`；`jq .stats evidence/p5/perf-pty.json`；`zstd -qdc evidence/p5/perf-component.json.zst | jq '.samples[] | {name, limit, p95: (.samples | sort | .[949])}'`（既有 pi-ui 基准顶层数组字段为 `results`）。
