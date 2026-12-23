import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, http } from "./client";
import type { Sent } from "./session";
import { applyEvent, mergeHistory, questionFor, replyFor, type ChatMessage, type History, type StreamEvent } from "./types";

/** The conversation with Genie. It lives above every screen, so that closing the panel or opening a menu neither stops a reply nor loses one. */
export function useConversation({ refresh, onEvent }: { refresh: () => Promise<void>; onEvent: (e: StreamEvent) => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversation, setConversation] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stats, setStats] = useState("");
  /** Set for as long as a message is being answered, without waiting for React, so that a typed and a spoken message cannot both start. */
  const answering = useRef(false);
  const current = useRef<{ turn: string; ctl: AbortController } | null>(null);
  /** Goes up with "New chat", so that history requested before it is ignored. */
  const chat = useRef(0);

  /** Loads the stored conversation, waiting for a turn that a server is still working on. Null if it could not be read. */
  const loadHistory = useCallback(async (patience: number): Promise<ChatMessage[] | null> => {
    const mine = chat.current;
    for (let failures = 0, waited = false; ;) {
      try {
        const h = await http<History>("GET", "/api/conversation");
        if (mine !== chat.current) return h.messages;
        setConversation((c) => c ?? h.id);
        setMessages((m) => mergeHistory(h.messages, m));
        // This page's own turn is followed through its stream.
        if (!h.running || h.running === current.current?.turn) { if (waited) await refresh(); return h.messages; }
        waited = true;
      } catch { if (++failures >= patience) return null; }
      await new Promise((r) => setTimeout(r, 1000));
      if (mine !== chat.current) return [];
    }
  }, [refresh]);
  useEffect(() => { void refresh(); void loadHistory(3); }, [refresh, loadHistory]);

  const note = (e: StreamEvent) => {
    onEvent(e);
    const s = e.type === "done" && e.status === "COMPLETED" ? e.stats : undefined;
    if (s) setStats(`${s.toolCalls} tool ${s.toolCalls === 1 ? "call" : "calls"}, ${(s.ms / 1000).toFixed(1)} s, ${s.tokens.toLocaleString("en-IN")} tokens${s.costUsd !== null ? `, about $${s.costUsd.toFixed(4)}` : ""}.`);
  };

  /** Every message goes through here, typed or spoken. Sending again with the same `turn` replaces the first try on the page, and the server accepts it only once. */
  const send = async (text: string, turn: string = crypto.randomUUID(), accepted?: () => void): Promise<Sent> => {
    if (answering.current) return "busy";
    answering.current = true;
    const reply = replyFor(turn);
    setMessages((m) => [...m.filter((x) => x.turn !== turn), questionFor(turn, text), reply]);
    setStreaming(true);
    const push = (e: StreamEvent) => { setMessages((m) => m.map((x) => (x.id === reply.id ? applyEvent(x, e) : x))); note(e); };
    const ctl = new AbortController();
    current.current = { turn, ctl };
    // The server has said how this ended.
    let finished = false;
    let how: Sent = "unknown";
    try {
      const res = await fetch("/api/chat", { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text, turn_id: turn, ...(conversation ? { conversation_id: conversation } : {}) }) });
      if (!res.ok || !res.body) {
        finished = true; how = "unsent";
        const { error } = await res.json();
        // It had arrived the first time after all, so look up what became of it.
        if (error.code === "CONFLICT" && !error.details) finished = false;
        if (error.code === "UNAUTHENTICATED") window.location.assign("/login");
        throw new Error(error.message);
      }
      accepted?.();
      setConversation(res.headers.get("x-conversation-id"));
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const l of lines) if (l) { const e = JSON.parse(l) as StreamEvent; push(e); if (e.type === "done") { finished = true; how = e.status === "FAILED" ? "failed" : "done"; } }
      }
    } catch (e) {
      if (finished) push({ type: "error", message: errorText(e) });
    }
    current.current = null;
    // Cut off, so this page cannot know what happened. The stored turn does.
    if (!finished) {
      const stored = await loadHistory(10);
      how = !stored ? "unknown" : stored.some((m) => m.id === reply.id) ? "done" : "unsent";
      if (how !== "done") push({ type: "error", message: "The connection was lost. Check your cart and orders before you try again." });
    }
    await refresh();
    answering.current = false;
    setStreaming(false); setStopping(false);
    return how;
  };

  /** The reply keeps streaming until the server says how it ended: whatever had already been done is shown, never hidden. */
  const stop = async () => {
    const c = current.current;
    if (!c) return;
    setStopping(true);
    try { await http("POST", "/api/chat/stop", { turn_id: c.turn }); } catch { c.ctl.abort(); }
  };
  const reset = () => void http<{ id: string }>("POST", "/api/conversation").then((c) => { chat.current++; setConversation(c.id); setMessages([]); setStats(""); }).catch(() => { /* the old conversation stays */ });
  /** For a typed message: false if another one is still being answered. */
  const type = (text: string) => { if (answering.current) return false; void send(text); return true; };
  return { messages, streaming, stopping, stats, send, type, stop, reset };
}
