import type { Usage } from "./types";

/**
 * USD per million tokens, used only for estimates. Anthropic list prices as of November
 * 2026; OpenAI standard short-context prices as of December 2026. For any other model set
 * LLM_PRICE_INPUT and LLM_PRICE_OUTPUT (and optionally LLM_PRICE_CACHED).
 */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "gpt-6.1-terra": { input: 1, output: 5, cacheRead: 0.05 },
  "gpt-6-luna": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

/** Null means the price is not known, which is reported as such rather than as zero. */
export function estimateCostUsd(model: string, u: Usage, env: Record<string, string | undefined> = process.env): number | null {
  const input = Number(env.LLM_PRICE_INPUT);
  const output = Number(env.LLM_PRICE_OUTPUT);
  const p = input && output ? { input, output, cacheRead: Number(env.LLM_PRICE_CACHED) || input } : PRICES[model];
  if (!p) return null;
  // Five-minute cache writes cost 1.25x the input price.
  return (u.input * p.input + u.cacheRead * p.cacheRead + u.cacheWrite * p.input * 1.25 + u.output * p.output) / 1e6;
}
