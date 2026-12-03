# pi-ask / pi-ui 发布手册

适用版本：`@jackice/pi-ui@0.10.0`、`@jackice/pi-ask@0.1.0`。发布前必须完成 `docs/acceptance.md` 中仍然 NOT RUN 的门禁；本文件只描述操作顺序，不替代验收签署。

## 0. 前置

```sh
npm whoami                       # 必须返回 jackice
git -C pi-ui status --short      # 必须为空
git -C pi-ask status --short     # 必须为空
```

`pi-ask@0.1.0` 依赖 `@jackice/pi-ui ^0.10.0`，因此 **pi-ui 必须先发**；否则新装 `pi-ask` 会解析失败。

## 1. 发布 pi-ui

```sh
cd pi-ui
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
npm publish --access public
npm view @jackice/pi-ui version dist-tags
```

验收：`version` 为 `0.10.0`，`latest` 指向它；包内仅 `dist`、README、CHANGELOG、LICENSE、THIRD_PARTY_NOTICES。

## 2. 发布 pi-ask

```sh
cd pi-ask
npm ci || npm install
npm run build
npm test
npm publish --access public
npm view @jackice/pi-ask version dist-tags dependencies
```

验收：依赖解析到 `@jackice/pi-ui@^0.10.0`；包内为 `dist`、README、LICENSE、package.json。

## 3. 发布后复验（真 registry）

```sh
d=$(mktemp -d) && cd "$d" && npm init -y
npm install @jackice/pi-ask@0.1.0 @jackice/pi-approval-gate@0.2.0
node -e "console.log(require.resolve('@jackice/pi-ask'), require.resolve('@jackice/pi-ui'))"
```

用安装后的入口重跑：

- `tests/pty/product.py`：真实问答、取消、20×8 降级、重启历史。
- `tests/pty/a21.py`：Ask 回答不授权 bash；gate 仍拦截。
- `tests/pty/a22`（或 `scripts/test-install.py`）：安装、问答、卸载/reload、原生历史可读。

归档 `npm ls --json`、`package-lock.json`、解析路径与实际版本。

## 4. 回滚

```sh
npm dist-tag add @jackice/pi-ui@0.9.3 latest
npm dist-tag add @jackice/pi-ask@<上一版本> latest
```

`pi-ask` 首次发布没有上一版本时，使用 `npm deprecate @jackice/pi-ask@0.1.0 "..."` 并指引卸载；72 小时内可按 npm 政策 `npm unpublish`，超过则只发补丁版本。发布失败不得重写已发布版本号。

## 5. 记录

发布后把 registry 版本、发布时间、CI 与复验 run、tarball SHA-256 写入 `docs/acceptance.md` 的 CI/DEP/A22 行，并保留回滚命令执行结果。
