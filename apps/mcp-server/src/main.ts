import "../../../scripts/env";
import { createApp } from "./app";

const port = Number(process.env.PORT ?? process.env.MCP_PORT ?? 4001);
const server = createApp(process.env.COMMERCE_API_URL ?? "http://127.0.0.1:4000").listen(port, (err?: Error) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log(`MCP server on http://127.0.0.1:${port}/mcp`);
});
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => server.close(() => process.exit(0)));
