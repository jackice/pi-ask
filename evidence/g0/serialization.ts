import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI): void {
  const baseUrl = process.env.G0_LOOPBACK_URL;
  if (!baseUrl?.startsWith("http://127.0.0.1:")) throw new Error("G0 requires loopback");
  pi.registerProvider("g0-loopback", {
    baseUrl, apiKey: "fixture-not-a-secret", api: "openai-completions",
    models: [{ id: "g0-schema", name: "G0 schema probe", reasoning: false, input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 16000, maxTokens: 1000 }],
  });
  if (process.env.G0_SCHEMA_BASELINE === "1") return;
  pi.registerTool({
    name: "ask", label: "Ask", description: "G0 schema probe", exposure: "model-only",
    parameters: { type: "object", additionalProperties: false, required: ["questions"], properties: {
      questions: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "question"],
        properties: { id: { type: "string" }, question: { type: "string" }, type: { type: "string", enum: ["single", "multi", "text"] } } },
      },
    } },
    async execute() {
      return { content: [{ type: "text", text: "G0_SERIALIZATION_RESULT" }], details: { version: 1 } };
    },
  });
}
