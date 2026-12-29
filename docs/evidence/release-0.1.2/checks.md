# pi-ask 0.1.2 发布候选检查

日期：2026-12-29。范围：加固组件销毁异常路径与工具参数验证异常边界（审阅 P1 修复）；沿用以 Pi 1.7.0、pi-ui 0.11.6 为基线的发布流程。此记录不构成历史 V1 全量验收签署。

## 候选与产物

- 源码基线：`release/0.1.1` `c43ad8a`；审阅修复提交 `2708f4c`（cherry-pick 自 `main` `b45860e`）；版本提交 `f37e259`。
- Ask：`@jackice/pi-ask@0.1.2`，tarball SHA-256 `beec7eda0a8ab2f4dc417215cfb104a7c7f4757d227371c8edaabd7cb79092f8`。
- 冻结 CI UI：`@jackice/pi-ui@0.11.6`；干净 registry 安装解析到 `@jackice/pi-ui@0.11.8`（依赖范围 `^0.11.6`）。
- 构建 Node：25.9.0。冻结 CI 宿主：Pi 1.7.0；额外真实 PTY 验证宿主：Pi 1.9.1。
- tarball 19 个文件，仅含 `dist/`、README、LICENSE、package.json。

## 已运行检查

| 检查 | 结果 |
|---|---|
| `npm test` | 70 项通过 |
| `npm run typecheck`、`npm run build` | 通过 |
| `bash scripts/ci.sh check` | 冻结安装、类型、构建、依赖边界、无宿主生产包导入通过 |
| `bash scripts/ci.sh coverage` | 核心与适配层覆盖率门禁通过，未降低阈值 |
| `bash scripts/ci.sh test:pty` | Pi 1.7.0 真实 PTY、pad 0/1 检查、安装包产品场景全部通过 |
| GitHub Actions | [run 52541265175](https://github.com/jackice/pi-ask/actions/runs/52541265175)（`release/0.1.2` `f37e259`）check/coverage/test:pty 全部成功 |
| 本地 tarball 干净安装 | 解析 Ask 0.1.2、UI 0.11.8；Pi 1.9.1 上 product submit/history/cancel/small 通过 |
| registry 下载复核 | 下载 tarball SHA-256 与本地一致；依赖范围 `@jackice/pi-ui ^0.11.6` |
| registry 精确版本干净安装 | `@jackice/pi-ask@0.1.2` + `@jackice/pi-ui@0.11.8`；Pi 1.9.1 上 product 四项通过（见 `npm-ls.json`） |

## 发布与接入

- 先以 `npm publish <tarball> --access public --tag next` 发布 0.1.2，回读确认版本与 tarball 后提升 `latest`；`latest`/`next` 均为 `0.1.2`，registry 元数据见 `registry.json`。
- 生产用户级安装 `~/.pi/agent/npm` 已更新为 `@jackice/pi-ask@0.1.2`，lock 记录 0.1.2，依赖 UI 0.11.8；`pi list` 可见原用户包配置，未改动设置中的 `npm:@jackice/pi-ask` 条目。
- `pi update npm:@jackice/pi-ask` 在发布元数据传播/已装版本判断期间返回已最新但未升级，随后使用 `npm update @jackice/pi-ask --prefer-online` 完成实际升级并核验版本与 lock。

## 未完成项与发布约束

- 0.1.1 记录的历史全量缺口仍保留：DEP-03 全栈旧消费者替换、受影响的性能与实机人工验收、REV-01/REV-03 全量签署均未关闭。
- 本次发布只覆盖审阅 P1 修复与随版本产出的验证；不宣称 V1 全量验收完成。
