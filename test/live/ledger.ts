/** Lets the gate inside the Genie process reach the budget in this one. */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { ROOT } from "../../scripts/env";
import type { Asked, Budget, Outcome } from "./budget";

export async function serveLedger(budget: Budget) {
  // Unguessable, so that no other program on this machine can take part.
  const secret = `/${randomBytes(16).toString("hex")}`;
  const server = createServer(async (q, s) => {
    let raw = "";
    for await (const c of q) raw += c;
    const reply = (status: number, body: object) => { s.writeHead(status, { "content-type": "application/json" }); s.end(JSON.stringify(body)); };
    try {
      const b = JSON.parse(raw);
      if (q.url === `${secret}/reserve`) { const { host, ...asked } = b as Asked & { host: string }; reply(200, budget.reserve(asked, host)); }
      else if (q.url === `${secret}/settle`) { budget.settle(b.n as number, b.outcome as Outcome); reply(200, {}); }
      else reply(404, {});
    } catch { reply(400, {}); }
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${secret}`;
  return {
    env: (upstream: string, maxOutput: number) => ({
      NODE_OPTIONS: `--import=${pathToFileURL(resolve(ROOT, "test/live/gate.mjs")).href}`,
      LIVE_GATE_LEDGER: url, LIVE_GATE_UPSTREAM: new URL(upstream).origin, LIVE_GATE_MAX_OUTPUT: String(maxOutput),
    }),
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}
