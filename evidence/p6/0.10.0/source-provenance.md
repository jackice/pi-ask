# 0.10.0 候选源码追溯

`source-inputs.tar.xz`（SHA-256 `2671384c40d6ce325fce88f4beae97cc1cb17ff0d4652cb7c4d26815fd5f0582`）归档两包的实际生产构建输入：源码、构建配置、包清单、许可和随包文档。还包含 pi-ui 的冻结 pnpm 锁和独立 Ask TypeScript 工具链的 npm 锁。不含 `dist`、`node_modules`、用户配置或凭据。

| 包 | 绑定提交（含完整构建树） | 重建 tarball SHA-256 |
|---|---|---|
| `@jackice/pi-ui@0.10.0` | `1c5e2414b36f0d4eb63a6661c960eae25257a4b9`（父提交 `ed7166d…`，含此前工作区中的 viewport 改动） | `f42b627c8a6ea7e3e9c8201cd2b07e1a9b19efae61c998a62f0eb9788550775e` |
| `@jackice/pi-ask@0.1.0` | `60179744dc44ffe7cb1cb26186a498341201f7e5`（首个提交 `284dbc43…`；该后续提交只加 CI 锁与忽略例外，不进入 tarball） | `44b950f1f9cde1346577361023ad21aaeb8e6d234b89d8e7fa491a8387f794bb` |

在 macOS arm64、Node 25.9.0、npm 11.15.0、pnpm 11.17.0，以锁定的 Pi 1.7.0 类型包在空临时目录重建。Ask 工具链为 TypeScript 5.9.3、`@types/node@24.19.4`、`undici-types@7.24.6`。脚本检查 Pi CLI 与源码快照哈希，冻结安装工具链并构建两包；每个结果与 `artifacts/` 原件逐字节比较，而非只比较版本或文件名。

```sh
# 从 pi-ask 根目录执行；使用独立安装的 Pi，不需要启动 Pi。
PI_ASK_HOST_TYPES=/path/to/pi-1.7.0/node_modules/@earendil-works/pi-coding-agent \
  bash scripts/rebuild-archived-candidate.sh
```

本次重建退出 0，两个 `cmp` 均通过。

提交级复核另用 `git archive <commit>` 导出上述两个提交，在独立临时目录完成同样冻结构建与打包；两份 tarball 仍与 `artifacts/` 逐字节相同。该检查证明“绑定提交 → 归档字节”可复算，不等同公开 npm 发布；`pi-ask` 的 CI 锁提交不改变 tarball。两个仓库未推送，未发布。
