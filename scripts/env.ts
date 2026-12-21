import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { parsed } = config({ path: resolve(ROOT, ".env"), quiet: true });
// Variables already set in the shell win over .env, as usual. A stale exported key is easy to miss, so say so.
for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "LLM_PROVIDER", "LLM_MODEL"]) {
  if (parsed?.[k] && process.env[k] !== parsed[k]) console.warn(`Note: ${k} is set in your shell and overrides the different value in .env. Run \`unset ${k}\` to use .env.`);
}
