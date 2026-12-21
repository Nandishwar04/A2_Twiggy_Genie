/** A model that follows a fixed script, one list of actions per turn, so that conversations can be tested without an LLM. */
import type { LlmProvider, TurnResult } from "@twiggy/agent";

/** In arguments, "$last" and "$first" stand for the newest and the oldest confirmation id the model has received. */
export type Action = string | [tool: string, args?: Record<string, unknown>];

export function scriptedModel(turns: Action[][]): LlmProvider & { heard: string[] } {
  let turn = -1; let step = 0; let n = 0;
  const ids: string[] = [];
  const heard: string[] = [];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  return {
    name: "scripted", model: "scripted", heard,
    addUser: (h, text) => { h.push({ role: "user", content: text }); turn++; step = 0; },
    addToolResults: (h, results) => {
      for (const r of results) {
        h.push({ output: r.text }); heard.push(r.text);
        const id = JSON.parse(r.text).result?.confirmation_id;
        if (id && r.call.name === "preview_order") ids.push(id);
      }
    },
    async run({ onText }): Promise<TurnResult> {
      const a = turns[turn]?.[step++] ?? "(nothing more to say)";
      if (typeof a === "string") { onText(a); return { calls: [], stop: "done", usage }; }
      const input = Object.fromEntries(Object.entries(a[1] ?? {}).map(([k, v]) => [k, v === "$last" ? ids.at(-1) : v === "$first" ? ids[0] : v]));
      return { calls: [{ id: `s${++n}`, name: a[0], input }], stop: "tools", usage };
    },
  };
}
