import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";

export default function (pi: ExtensionAPI): void {
  const streaming = process.env.G0_STREAM_ARGS === "1";
  const faux = fauxProvider(streaming ? { tokensPerSecond: 35, tokenSize: { min: 2, max: 2 } } : {});
  let renderedIncompleteArgs = false;
  pi.registerProvider(faux.provider);
  let closeOnShutdown: (() => void) | undefined;
  pi.registerCommand("g0-reset", {
    description: "Probe host-driven removal of an inline component",
    async handler(_args, ctx) {
      const disposed = Promise.withResolvers<"dispose">();
      const custom = ctx.ui.custom<void>(() => ({
        render: () => ["G0_RESET_ACTIVE"],
        invalidate() {},
        handleInput(input: string) {
          if (input === "r") void ctx.newSession().catch(() => ctx.ui.notify("G0_RESET_FAILED", "error"));
        },
        dispose() { disposed.resolve("dispose"); },
      }));
      const source = await Promise.race([custom, disposed.promise]);
      process.stderr.write(`G0_RESET_${source === "dispose" ? "DISPOSED" : "UNEXPECTED_DONE"}\n`);
    },
  });
  pi.on("before_agent_start", (event) => {
    if (event.messageType !== "user") return;
    const { prompt } = event;
    const ask = fauxToolCall("ask", { name: prompt === "abort-before-open" ? "abort-before-open" : "fixture" });
    if (streaming) ask.arguments.question = "G0_STREAM_ARG_UNIQUE_51 " + "long question ".repeat(8);
    const bash = fauxToolCall("bash", { command: "printf G0_UNEXPECTED_EXECUTION > g0-executed" });
    const calls = prompt === "ask-first" ? [ask, bash]
      : prompt === "gate-first" ? [bash, ask]
      : prompt === "nested" ? [fauxToolCall("g0_nested", {})] : [ask];
    faux.setResponses([fauxAssistantMessage(calls), fauxAssistantMessage("G0_TURN_DONE")]);
  });
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui" || !ctx.hasUI) return;
    pi.registerTool({
      name: "g0_nested", label: "Nested probe", description: "Test model-only visibility",
      parameters: { type: "object", properties: {} },
      async execute(_id, _args, _signal, _update, toolCtx) {
        const visible = toolCtx.tools.some((tool) => tool.name === "ask");
        const result = await toolCtx.executeTool("ask", { name: "fixture" });
        const status = !visible && result.isError === true ? "G0_NESTED_BLOCKED" : "G0_NESTED_EXPOSED";
        toolCtx.ui.notify(status, "info");
        return { content: [{ type: "text", text: status }], details: {} };
      },
    });
    if (pi.getAllTools().some((tool) => tool.name === "ask")) {
      ctx.ui.notify("G0_READY_EXISTING", "info");
      return;
    }
    pi.registerTool({
      name: "ask", label: "Ask", description: "G0 tool", exposure: "model-only", executionMode: "sequential",
      renderShell: "self",
      renderCall: (_args, _theme, context) => ({
        render: () => {
          if (streaming && !context.argsComplete) renderedIncompleteArgs = true;
          return process.env.G0_SHORT_CALL ? ["G0_ASK_CALL"] : [];
        },
        invalidate() {},
      }),
      renderResult: (result, options) => ({
        render: () => options.isPartial ? [] : [
          `G0_RESULT_${options.expanded ? "EXPANDED" : "COMPACT"} ${
            result.details && typeof result.details === "object" && "name" in result.details
              && typeof result.details.name === "string" ? result.details.name : "missing"}`,
          ...(streaming ? ["G0_STREAM_ARG_UNIQUE_51"] : []),
        ],
        invalidate() {},
      }),
      parameters: { type: "object", properties: { name: { type: "string" }, question: { type: "string" } }, required: ["name"], additionalProperties: false },
      async execute(_id, args, signal, update, toolCtx) {
        if (args.name === "abort-before-open") {
          toolCtx.abort();
          toolCtx.ui.notify("G0_PREOPEN_ABORT", "info");
        }
        if (signal?.aborted) throw signal.reason;
        if (args.name === "fixture") {
          update?.({ content: [{ type: "text", text: "G0_PRIVATE_PARTIAL" }], details: { name: "G0_PRIVATE_PARTIAL" } });
        }
        toolCtx.ui.setEditorText("G0_EDITOR_RESTORED");
        let close: (() => void) | undefined;
        const abort = () => close?.();
        signal?.addEventListener("abort", abort, { once: true });
        try {
          const status = await toolCtx.ui.custom<string>((tui, _theme, _keys, done) => {
            close = () => done("aborted");
            closeOnShutdown = () => done("shutdown");
            let pasted = false;
            let key = "";
            let previousKey = "";
            return {
              render: () => [
                ...(streaming && renderedIncompleteArgs ? ["G0_INCOMPLETE_ARGS_RENDERED"] : []),
                pasted ? "G0_PASTE_ATOMIC" : key ? `G0_KEY_${key} PREV_${previousKey}` : `G0_VIEW_${args.name}_${tui.terminal.columns}x${tui.terminal.rows}`,
                ...(tui.terminal.rows === 12 ? [
                  "G0_NAV", "G0_CONTENT_FIRST", "G0_CONTENT_LAST", "G0_ERROR_SLOT", "G0_FOOTER",
                ] : []),
              ],
              invalidate() {},
              handleInput(input: string) {
                if (input === "\x1b") done("cancelled");
                else if (input === "x") toolCtx.abort();
                else if (input === "\x1b[200~x?n中文\n\x1b[201~") {
                  pasted = true;
                  tui.requestRender();
                }
                else {
                  previousKey = key;
                  key = Buffer.from(input).toString("hex");
                  tui.requestRender();
                }
              },
              dispose() { toolCtx.ui.notify("G0_DISPOSED", "info"); },
            };
          });
          if (process.env.G0_SHUTDOWN_MARKER) {
            process.stderr.write(`G0_CUSTOM_SETTLED_${status}\n`);
          }
          toolCtx.ui.notify(`G0_CLOSED_${status}`, "info");
          if (signal?.aborted) {
            if (status === "aborted") {
              toolCtx.ui.setEditorText("G0_EDITOR_RESTORED_AFTER_LATE");
              close?.();
            }
            throw signal.reason;
          }
          return { content: [{ type: "text", text: status }], details: { status, name: args.name } };
        } finally {
          closeOnShutdown = undefined;
          signal?.removeEventListener("abort", abort);
        }
      },
    });
    if (process.env.G0_BOTTOM_WIDGET === "1") {
      ctx.ui.setWidget("g0-bottom", ["G0_WIDGET_FIRST", "G0_WIDGET_LAST"], { placement: "belowEditor" });
    }
    ctx.ui.notify("G0_READY", "info");
  });
  pi.on("session_shutdown", (_event, ctx) => {
    closeOnShutdown?.();
    if (process.env.G0_SHUTDOWN_MARKER) {
      ctx.ui.notify("G0_SESSION_SHUTDOWN", "info");
      process.stderr.write("G0_SESSION_SHUTDOWN\n");
    }
  });
}
