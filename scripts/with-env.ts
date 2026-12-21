/** Runs a command with the repository's .env loaded: tsx scripts/with-env.ts <cmd> [...args] */
import { spawnSync } from "node:child_process";
import "./env";

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) throw new Error("usage: with-env <command> [...args]");
process.exit(spawnSync(cmd, args, { stdio: "inherit" }).status ?? 1);
