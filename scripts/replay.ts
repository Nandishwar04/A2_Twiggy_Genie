/**
 * Plays the decisions recorded in an earlier report back through today's agent, services and
 * scoring. It costs nothing and calls no model, so it says nothing new about the model: it shows
 * how the present rules judge answers that were really given.
 */
import type { LlmProvider, ToolCall, TurnResult } from "@twiggy/agent";
import { noUsage } from "@twiggy/agent";

type Action = { tool: string; args: Record<string, unknown> } | { text: string };
/** Reads the transcript lines of a report into the model's actions, turn by turn. */
export function recordedTurns(transcript: string[]): Action[][] {
  const turns: Action[][] = [];
  for (const line of transcript) {
    const tool = /^ {2}([a-z_]+) (\{.*\})$/s.exec(line);
    if (line.startsWith("USER: ")) turns.push([]);
    else if (line.startsWith("GENIE: ")) turns.at(-1)?.push({ text: line.slice(7) });
    else if (tool) turns.at(-1)?.push({ tool: tool[1]!, args: JSON.parse(tool[2]!) as Record<string, unknown> });
  }
  return turns;
}

export function replayProvider(transcript: string[]): LlmProvider {
  const turns = recordedTurns(transcript);
  let turn = -1; let step = 0; let n = 0; let confirmation = "";
  return {
    name: "scripted", model: "replay",
    addUser: (h, text) => { h.push({ role: "user", content: text }); turn++; step = 0; },
    addToolResults: (h, results) => {
      for (const r of results) { h.push({ tool: r.call.name, output: r.text }); confirmation = (JSON.parse(r.text) as { result?: { confirmation_id?: string } }).result?.confirmation_id ?? confirmation; }
    },
    async run({ onText }): Promise<TurnResult> {
      const a = turns[turn]?.[step++] ?? { text: "(the recording has no more replies)" };
      if ("text" in a) { onText(a.text); return { calls: [], stop: "done", usage: noUsage() }; }
      // Confirmation ids are random, so the recorded one stands for the one just issued.
      const input = a.tool === "place_order" ? { ...a.args, confirmation_id: confirmation } : a.args;
      const call: ToolCall = { id: `replay-${++n}`, name: a.tool, input };
      return { calls: [call], stop: "tools", usage: noUsage() };
    },
  };
}
