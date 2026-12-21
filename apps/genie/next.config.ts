import { resolve } from "node:path";
import { config } from "dotenv";
import type { NextConfig } from "next";

const root = resolve(import.meta.dirname, "../..");
const { parsed } = config({ path: resolve(root, ".env"), quiet: true });
for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "LLM_PROVIDER", "LLM_MODEL"]) {
  if (parsed?.[k] && process.env[k] !== parsed[k]) console.warn(`Note: ${k} is set in your shell and overrides the different value in .env. Run \`unset ${k}\` to use .env.`);
}
const commerce = process.env.COMMERCE_API_URL ?? "http://127.0.0.1:4000";
const mcp = process.env.MCP_URL ?? "http://127.0.0.1:4001/mcp";

export default {
  transpilePackages: ["@twiggy/shared", "@twiggy/agent"],
  turbopack: { root },
  outputFileTracingRoot: root,
  devIndicators: false,
  // One public origin for external clients: the same /mcp and token endpoint, passed straight through.
  rewrites: async () => [
    { source: "/mcp", destination: mcp },
    { source: "/api/eval/token", destination: `${commerce}/api/eval/token` },
  ],
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" },
    ],
  }],
} satisfies NextConfig;
