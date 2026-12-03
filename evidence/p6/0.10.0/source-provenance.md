# 0.10.0 候选源码追溯

`source-inputs.tar.xz`（SHA-256 `2671384c40d6ce325fce88f4beae97cc1cb17ff0d4652cb7c4d26815fd5f0582`）归档两包的实际生产构建输入：源码、构建配置、包清单、许可和随包文档。还包含 pi-ui 的冻结 pnpm 锁和独立 Ask TypeScript 工具链的 npm 锁。不含 `dist`、`node_modules`、用户配置或凭据。

| 包 | 源码来源 | 重建 tarball SHA-256 |
|---|---|---|
| `@jackice/pi-ui@0.10.0` | 工作区基于 `ed7166dbc7febbf54e837b670212f7aa9a20f4c7`；包含已纳入候选的未提交改动，不是纯 HEAD 构建 | `f42b627c8a6ea7e3e9c8201cd2b07e1a9b19efae61c998a62f0eb9788550775e` |
| `@jackice/pi-ask@0.1.0` | 原候选构建时仓库无 HEAD；以快照标识，不补写不存在的原始提交 SHA | `44b950f1f9cde1346577361023ad21aaeb8e6d234b89d8e7fa491a8387f794bb` |

在 macOS arm64、Node 25.9.0、npm 11.15.0、pnpm 11.17.0，以锁定的 Pi 1.7.0 类型包在空临时目录重建。Ask 工具链为 TypeScript 5.9.3、`@types/node@24.19.4`、`undici-types@7.24.6`。脚本检查 Pi CLI 与源码快照哈希，冻结安装工具链并构建两包；每个结果与 `artifacts/` 原件逐字节比较，而非只比较版本或文件名。

```sh
# 从 pi-ask 根目录执行；使用独立安装的 Pi，不需要启动 Pi。
PI_ASK_HOST_TYPES=/path/to/pi-1.7.0/node_modules/@earendil-works/pi-coding-agent \
  bash scripts/rebuild-archived-candidate.sh
```

本次重建退出 0，两个 `cmp` 均通过。快照证明归档字节可重建，不替代发布时的源码提交 SHA，也不声称归档包含当前工作区中所有测试或后续 CI 改动。未修改两个候选包，未提交、推送或发布。
