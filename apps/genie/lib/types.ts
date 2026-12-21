import type { AgentEvent, McpResult } from "@twiggy/agent";

export interface ToolTrace { id: string; name: string; args: Record<string, unknown>; status: "running" | "ok" | "failed" | "blocked"; ms?: number; data?: unknown; error?: McpResult["error"] }
export type Part = { kind: "text"; text: string } | { kind: "tool"; tool: ToolTrace } | { kind: "error"; text: string } | { kind: "notice"; text: string };
/** `turn` ties a question to its answer. The browser and the server use the same ids, so the two copies can be merged. */
export interface ChatMessage { id: string; role: "user" | "assistant"; parts: Part[]; turn?: string }
/** `done` is sent last, once the turn has been stored. A stream that ends without it was cut off. */
export type StreamEvent = AgentEvent | { type: "done"; status: "COMPLETED" | "CANCELLED" | "FAILED"; stats?: { toolCalls: number; tokens: number; costUsd: number | null; ms: number } };
export interface History { id: string | null; messages: ChatMessage[]; /** The turn a server is still working on. */ running: string | null }

export const questionFor = (turn: string, text: string): ChatMessage => ({ id: `q-${turn}`, turn, role: "user", parts: [{ kind: "text", text }] });
export const replyFor = (turn: string): ChatMessage => ({ id: `a-${turn}`, turn, role: "assistant", parts: [] });
/** The stored copy wins, but nothing that only the browser knows about yet is dropped. */
export const mergeHistory = (stored: ChatMessage[], local: ChatMessage[]) => {
  const known = new Set(stored.map((m) => m.id));
  return [...stored, ...local.filter((m) => !known.has(m.id))];
};

/** Folds one stream event into a message. Shared by the server, which stores it, and the browser, which shows it. */
export function applyEvent(m: ChatMessage, e: StreamEvent): ChatMessage {
  const parts = [...m.parts];
  const last = parts.at(-1);
  switch (e.type) {
    case "text":
      if (last?.kind === "text") parts[parts.length - 1] = { kind: "text", text: last.text + e.delta };
      else if (e.delta.trim()) parts.push({ kind: "text", text: e.delta.trimStart() });
      break;
    case "tool_start": parts.push({ kind: "tool", tool: { id: e.id, name: e.name, args: e.args, status: "running" } }); break;
    case "tool_end": {
      const i = parts.findIndex((p) => p.kind === "tool" && p.tool.id === e.id);
      const p = parts[i];
      if (p?.kind === "tool") parts[i] = { kind: "tool", tool: { ...p.tool, status: e.ok ? "ok" : e.blocked ? "blocked" : "failed", ms: e.ms, data: e.data, error: e.error } };
      break;
    }
    case "stopped": parts.push({ kind: "notice", text: e.message }); break;
    case "error": parts.push({ kind: "error", text: e.message }); break;
    case "done": break;
  }
  return { ...m, parts };
}
