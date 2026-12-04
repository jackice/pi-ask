# MAN-01 / MAN-02 手动验证步骤

目标：用已发布包与真实 Ghostty + tmux 完成人工验收，产出可归档证据，随后进行 REV-03 最终签署。全程不写入真实 `~/.pi` 配置，使用临时 agent 目录。

## 0. 准备（一次性）

```sh
export REPO=/Users/jackice/dev/src/github.com/jackice/pi-ask
export MAN=$(mktemp -d /tmp/pi-ask-man.XXXXXX)
cd "$MAN"
npm init -y
npm install @jackice/pi-ask@0.1.0 @jackice/pi-approval-gate@0.2.2
mkdir -p agent evidence
cat > agent/settings.json <<'JSON'
{"approvalGate":{"mode":"always-ask","panel":true}}
JSON
node -p "JSON.parse(require('fs').readFileSync('node_modules/@jackice/pi-ui/package.json','utf8')).version"   # 0.10.0
```

确认只装一份 UI：

```sh
npm ls @jackice/pi-ui
```

预期只看到顶层 `@jackice/pi-ui@0.10.0`，没有 `pi-approval-gate/node_modules/@jackice/pi-ui`。

## 1. MAN-01：三问 + IME + 缩放 + 审批 + 恢复

### 启动

在 Ghostty 新标签页：

```sh
cd "$MAN"
tmux new -s man01
pi --agent-dir "$MAN/agent" -ne \
  -e node_modules/@jackice/pi-ask/dist/index.js \
  -e "$REPO/tests/pty/man3-provider.ts" \
  -e node_modules/@jackice/pi-approval-gate/index.ts \
  --model faux
```

首次可能出现目录信任提示，选择允许。看到 `MAN3_READY` 后开始。

### 步骤与预期

1. 输入 `man3` 回车。出现 `MAN_SINGLE` 单题（A/B）。
2. 按 `1` 选中 A，再回车进入 `MAN_MULTI`。
3. 在 `MAN_MULTI`：空格选 C，`↓` 到 D，空格选 D，回车进入 `MAN_TEXT`。
4. 在 `MAN_TEXT` 回车进入编辑：
   - 中文用系统 IME（`Ctrl+Space`）输入 `兼容旧数据`，必须经过候选框上屏。
   - emoji 用剪贴板粘贴（`Cmd+V`）输入 `👨‍👩‍👧‍👦`。Pi 1.7/1.8 的自定义组件输入会把非 BMP 字符替换成 U+FFFD；bracketed paste 路径保留原字符（A15 已覆盖）。
   确认组合符/ZWJ 不拆字；`Ctrl+Enter` 保存，再回车提交。
5. Review 页应显示三题答案；`Tab` 到 Submit 回车。出现 `MAN3_DONE`。
6. 缩放：`Ctrl+b` 后按方向键调整 pane，或拖动 Ghostty 窗口边缘，缩到约 60 列再放大。卡片不崩、不双框、题干/选项仍可读。
7. 焦点恢复：提交后在编辑器输入任意文字，确认可见并可删除。
8. 审批：输入 `deny` 回车。出现审批面板后按 `Esc` 拒绝。预期 `MAN_DENY_DONE`，且：
   ```sh
   test ! -e "$MAN/man-marker" && echo denied-ok
   ```
9. 恢复：执行 `/new` 回车，再执行 `/reload` 回车；返回当前会话历史应仍能看到刚才的 Ask 卡片与答案。若 `/new` 清空当前视图，用 `/resume` 选择刚才的会话。
10. 录屏或截图：`Cmd+Shift+5` 录屏，覆盖第 4、6、8、9 步；同时保存终端文本：
    ```sh
    tmux capture-pane -pS -5000 -t man01 > "$MAN/evidence/man01-screen.txt"
    ```

### 判据

- 中文 + emoji 经真实 IME 上屏后按一个 grapheme 编辑，提交结果不拆字。
- 缩放、焦点恢复、Esc 拒绝、`/new` 或 `/reload` 后历史均正常。
- 审批面板只有单框，无强制背景；拒绝后命令未执行。

## 2. MAN-02：八问压力帧 + 主题

保持同一安装，另开 tmux 会话：

```sh
cd "$MAN"
tmux new -s man02
pi --agent-dir "$MAN/agent" -ne \
  -e node_modules/@jackice/pi-ask/dist/index.js \
  -e "$REPO/tests/pty/man8-provider.ts" \
  --model faux
```

看到 `MAN8_READY` 后：

1. 输入 `man8` 回车。应看到 Q1–Q8 与 Review 标签、`1/8` 指示、每题 4 个选项与长描述。
2. 缩到约 60 列再恢复；等待帧、首帧、Review 各截一张图，确认无重复卡片、无双边框、无背景强制覆盖。
3. 用数字+回车逐题选择，最后在 Review 提交；确认每题摘要与选项正确。
4. 主题：打开 Ghostty 配置（另一终端执行 `ghostty +edit-config`），临时加入：
   ```ini
   theme = catppuccin-mocha
   background-opacity = 0.85
   ```
   保存后新开窗口重跑 `man8`，截图对比；再恢复原主题。确认无强制背景、文字仍可读。
5. 取消后立即输入：在题目中按 `Esc` 取消，再直接输入文字，确认焦点回到编辑器。
6. 保存：
   ```sh
   tmux capture-pane -pS -5000 -t man02 > "$MAN/evidence/man02-screen.txt"
   ```

## 3. 证据归档

```sh
mkdir -p "$REPO/evidence/p6/0.10.0/man-01" "$REPO/evidence/p6/0.10.0/man-02"
cp "$MAN"/evidence/* "$REPO/evidence/p6/0.10.0/man-01/"   # 录屏/截图/屏幕文本
```

把 MAN-02 的截图与屏幕文本放到 `man-02/`。告诉我文件已就位，我会：

1. 复核证据与判据，更新 MAN-01/02 结论。
2. 用 `review-handoff` 整理固定 SHA 的终审包，调用 reviewer 做 REV-01/REV-03；只有全部通过才记录签署。

## 4. 失败时

保留当帧截图与 `tmux capture-pane` 文本，不要修改矩阵；把失败步骤和预期/实际贴给我，我按 `systematic-debugging` 复现。
