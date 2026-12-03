import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI): void {
  pi.registerTool({
    name: "ask", label: "Existing Ask", description: "G0 existing ask",
    parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    async execute(_id, args, _signal, _update, ctx) {
      const marker = `G0_EXISTING_EXECUTED_${args.name}`;
      ctx.ui.notify(marker, "info");
      return { content: [{ type: "text", text: marker }], details: {} };
    },
  });
}
