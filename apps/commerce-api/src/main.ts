import "../../../scripts/env";
import { createPrisma } from "@twiggy/database";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { startSimulator } from "./orders";

const config = loadConfig();
const ctx = { prisma: createPrisma(), config, now: () => new Date() };
const app = createApp(ctx);
const server = app.listen(config.port, (err?: Error) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log(`Commerce API on http://127.0.0.1:${config.port}`);
});
const stop = startSimulator(ctx);
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => { stop(); server.close(() => void ctx.prisma.$disconnect().then(() => process.exit(0))); });
}
