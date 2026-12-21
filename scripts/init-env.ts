import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./env";

const target = resolve(ROOT, ".env");
if (existsSync(target)) console.log(".env already exists, leaving it alone");
else {
  const text = readFileSync(resolve(ROOT, ".env.example"), "utf8")
    .replace(/^JWT_SECRET=$/m, `JWT_SECRET=${randomBytes(32).toString("hex")}`)
    // Commented out so that keys already exported in your shell are not shadowed by blanks.
    .replace(/^(ANTHROPIC_API_KEY|OPENAI_API_KEY|LLM_PROVIDER|LLM_MODEL)=$/gm, "# $1=");
  writeFileSync(target, text, { mode: 0o600 });
  console.log("Created .env with a random JWT_SECRET");
}
