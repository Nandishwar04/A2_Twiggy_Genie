import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { ToolSpec } from "./types";

export interface McpResult { ok: boolean; data: unknown; error?: { code: string; message: string; details?: Record<string, unknown> } }

/** The same public MCP endpoint any other client uses, authenticated as the signed-in user. */
export class TwiggyMcp {
  private constructor(private readonly client: Client) {}

  static async connect(url: string, token: string) {
    const client = new Client({ name: "genie", version: "0.1.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    return new TwiggyMcp(client);
  }

  async tools(): Promise<ToolSpec[]> {
    const { tools } = await this.client.listTools();
    return tools.map((t) => ({ name: t.name, description: t.description ?? "", schema: t.inputSchema as Record<string, unknown> }));
  }

  async call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<McpResult> {
    const r = await this.client.callTool({ name, arguments: args }, undefined, { signal });
    const text = (r.content as { type: string; text?: string }[] | undefined)?.find((c) => c.type === "text")?.text ?? "";
    if (!r.isError) return { ok: true, data: r.structuredContent ?? JSON.parse(text) };
    try {
      const { error } = JSON.parse(text) as { error: McpResult["error"] & object };
      if (error?.code) return { ok: false, data: null, error };
    } catch { /* the SDK reports schema errors as plain text */ }
    return { ok: false, data: null, error: { code: "VALIDATION_ERROR", message: text.slice(0, 1000) } };
  }

  close() { return this.client.close(); }
}
