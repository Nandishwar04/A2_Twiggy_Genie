/**
 * Project-local Postgres. Data lives in .data/postgres and nothing is installed
 * system-wide. Skipped entirely if DATABASE_URL points somewhere else.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import pg from "pg";
import { ROOT } from "./env";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://twiggy:twiggy@127.0.0.1:5433/twiggy");
const testUrl = new URL(process.env.TEST_DATABASE_URL ?? "postgresql://twiggy:twiggy@127.0.0.1:5433/twiggy_test");
const dataDir = resolve(ROOT, ".data/postgres");
const action = process.argv[2] ?? "start";

if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "5433") {
  console.log(`DATABASE_URL points at ${url.hostname}:${url.port || 5432}; not managing a local Postgres.`);
  process.exit(0);
}

const platform = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
const require = createRequire(import.meta.url);
const bin = resolve(dirname(require.resolve(`@embedded-postgres/${platform}`)), "../native/bin");
const run = (cmd: string, args: string[], quiet = false) =>
  spawnSync(resolve(bin, cmd), args, { stdio: quiet ? "ignore" : "inherit" }).status ?? 1;

const running = () => existsSync(dataDir) && run("pg_ctl", ["-D", dataDir, "status"], true) === 0;

if (action === "status") console.log(running() ? `running on ${url.port}` : "stopped");
else if (action === "stop") {
  if (running()) run("pg_ctl", ["-D", dataDir, "-m", "fast", "stop"]);
  else console.log("not running");
} else {
  if (!existsSync(resolve(dataDir, "PG_VERSION"))) {
    mkdirSync(dirname(dataDir), { recursive: true });
    const pw = resolve(ROOT, ".data/pw");
    writeFileSync(pw, decodeURIComponent(url.password), { mode: 0o600 });
    const code = run("initdb", ["-D", dataDir, "-U", url.username, "-A", "scram-sha-256", `--pwfile=${pw}`, "-E", "UTF8", "--locale=C"], true);
    rmSync(pw);
    if (code) throw new Error("initdb failed");
  }
  if (!running()) {
    const code = run("pg_ctl", ["-D", dataDir, "-l", resolve(ROOT, ".data/postgres.log"), "-o", `-p ${url.port} -h 127.0.0.1 -k ''`, "-w", "start"], true);
    if (code) throw new Error("Postgres did not start; see .data/postgres.log");
  }
  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).toString() });
  await admin.connect();
  for (const name of [url, testUrl].map((u) => u.pathname.slice(1))) {
    const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [name]);
    if (!rowCount) await admin.query(`create database "${name.replace(/"/g, "")}"`);
  }
  await admin.end();
  console.log(`Postgres running on 127.0.0.1:${url.port}`);
}
