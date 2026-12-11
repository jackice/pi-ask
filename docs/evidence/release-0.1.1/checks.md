# pi-ask 0.1.1 发布候选检查

日期：2026-12-11。范围：历史卡片遵循 `outputPad`、pi-ui 升级到 `^0.11.6`，以及留白 PTY 夹具的可复现性修复。此记录不是历史 V1 全量验收签署。

## 候选与产物

- 源码起点：`f1dc53d779eed195b3fa37cb0014d53f8ae005f1`；本记录与后续 release 分支提交共同定位新增修改。
- Ask：`@jackice/pi-ask@0.1.1`，tarball SHA-256 `f1c762dbc81a87507d5ce5db8b83a93f38ecddf558d553d01431b4ea50ffc2eb`。
- UI：`@jackice/pi-ui@0.11.6`；冻结 CI tarball SHA-256 `f609cf7c92cf4b4f46ea068d4037bdeef6747b5d01776346cabd10551aeaae6b`。
- 构建 Node：25.9.0。冻结 CI 宿主：Pi 1.7.0；额外产品安装验证宿主：Pi 1.9.1。
- tarball 19 个文件，仅含 `dist/`、README、LICENSE、package.json；无测试夹具、证据或 source map。

## 已运行检查

| 检查 | 结果 |
|---|---|
| `node --test tests/unit/pty-contract.test.mjs` | 旧夹具因绝对路径断言失败；修复后通过 |
| `npm run typecheck`、`npm run build`、`npm test` | 通过；68 项测试 |
| `bash scripts/ci.sh check` | 冻结安装、类型、构建、依赖边界、无宿主生产包导入通过 |
| `bash scripts/ci.sh coverage` | 核心和适配层原有覆盖率门禁通过；未降低阈值 |
| `PI_ASK_PAD_EVIDENCE="$PWD/docs/evidence/release-0.1.1/padding" bash scripts/ci.sh test:pty` | 原 43 项场景及新增 pad 0/1 检查通过；实际渲染打包安装的 `dist/history.js` |
| 干净目录安装本地 Ask tarball，由 npm 解析普通依赖 | Ask 0.1.1、UI 0.11.6、get-east-asian-width 1.6.0；无生产宿主依赖；Ask 入口导入通过 |
| 安装后的入口运行 `tests/pty/product.py` | Pi 1.9.1 上提交、重启历史、取消、小窗口 4 项通过 |
| `npm publish <tarball> --dry-run --access public --tag next` | 通过；不代表已经发布 |
| 独立只读复审 | 无必须修复项；可作为代码候选，不等同历史全量门禁签署 |

独立审查引用：run `b241885f-3300-5be4-a9e0-19998bc2c094`，attempt `9be60fdb-e74e-516d-b0a2-e759e4da6861`。

Pi 设置仅接受 `outputPad` 0/1，真实 PTY 验证这两档；渲染器单测仍覆盖 0/1/2/4。证据见同目录 `padding/`，记录实际 UI 与宿主版本，不覆盖旧 0.10.2 证据。

## 未完成项与发布约束

- 本次提交的 GitHub Actions 结果需在推送后核对。
- DEP-03 全栈旧消费者原版/替换版、受候选变化影响的性能和实机人工验收、REV-01/REV-03 全量签署尚未完成。本次自动检查不将其改为 PASS。
- 用户此前选择先补齐原发布手册全部门禁，因此在上述门禁关闭前，不执行 npm 发布或提升 `latest`。
- npm 上现有 `latest` 为 0.1.0；0.1.1 当前仅为本地候选。未来发布须先使用 `next`，registry 复验后才提升 `latest`；pi-ui 0.11.6 已发布，不重复发布它。
