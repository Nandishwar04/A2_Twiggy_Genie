import { commerce, handler, requireToken } from "@/lib/server";
import { replyFor, type ChatMessage, type History } from "@/lib/types";

interface Stored { conversation: { id: string; state: { messages?: ChatMessage[] }; running_turn: string | null } | null }
export const GET = handler(async () => {
  const { conversation: c } = await commerce<Stored>("GET", "/api/conversations/latest", await requireToken());
  const stored = c?.state.messages ?? [];
  const answered = new Set(stored.filter((m) => m.role === "assistant").map((m) => m.turn));
  // A question whose server went away has no reply and never will, so say that instead of leaving it hanging.
  const messages = stored.flatMap((m): ChatMessage[] => m.role === "user" && m.turn && m.turn !== c?.running_turn && !answered.has(m.turn)
    ? [m, { ...replyFor(m.turn), parts: [{ kind: "notice", text: "This reply was interrupted. Check your cart and orders before you try again." }] }] : [m]);
  return Response.json({ id: c?.id ?? null, messages, running: c?.running_turn ?? null } satisfies History);
});
/** Starts a new conversation. */
export const POST = handler(async () => {
  const c = await commerce<{ id: string }>("POST", "/api/conversations", await requireToken());
  return Response.json({ id: c.id, messages: [], running: null } satisfies History);
});
