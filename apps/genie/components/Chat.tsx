"use client";
import { useEffect, useRef, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { SearchResult } from "@twiggy/shared";
import type { ChatMessage, Part, ToolTrace } from "@/lib/types";
import type { VoiceMode } from "@/lib/voice";
import { Results, type AddDish } from "./Dishes";
import { Notice } from "./ui";

const VERBS: Record<string, [string, string]> = {
  search_restaurants: ["Searching restaurants", "Searched restaurants"], get_menu: ["Reading a menu", "Read a menu"], add_to_cart: ["Updating the cart", "Updated the cart"],
  view_cart: ["Checking the cart", "Checked the cart"], preview_order: ["Preparing the preview", "Prepared the preview"], place_order: ["Placing the order", "Placed the order"],
  track_order: ["Checking the order", "Checked the order"], cancel_order: ["Cancelling the order", "Cancelled the order"],
};

function Trace({ tool: t }: { tool: ToolTrace }) {
  const [now, done] = VERBS[t.name] ?? [t.name, t.name];
  const label = t.status === "running" ? now : t.status === "ok" ? done : `${now}: ${t.status === "blocked" ? "held back" : "not possible"}`;
  return (
    <details className="group text-sm">
      <summary className="flex w-fit max-w-full list-none items-center gap-2 rounded-md py-0.5 pr-2 text-soft hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className={`size-2 shrink-0 rounded-full ${t.status === "running" ? "pulse-dot bg-marigold" : t.status === "ok" ? "bg-leaf" : "bg-chilli"}`} />
        <span className="truncate">{label}</span>
        <code className="hidden text-xs sm:inline">{t.name}</code>
        {t.ms !== undefined && <span className="text-xs tabular-nums">{t.ms} ms</span>}
        <span className="text-xs underline underline-offset-2 group-open:hidden">Details</span>
      </summary>
      <div className="mt-1 mb-2 space-y-2 rounded-lg border border-line bg-card p-3 text-xs">
        <p className="font-semibold">Sent</p><pre className="overflow-x-auto whitespace-pre-wrap">{JSON.stringify(t.args, null, 2)}</pre>
        {t.status !== "running" && <><p className="font-semibold">{t.error ? `Refused (${t.error.code})` : "Received"}</p><pre className="max-h-60 overflow-auto whitespace-pre-wrap">{t.error ? t.error.message : JSON.stringify(t.data, null, 2)}</pre></>}
      </div>
    </details>
  );
}

/** Model output never gets to render images, links or raw HTML. */
const Text = ({ children }: { children: string }) => (
  <div className="prose-chat max-w-prose leading-relaxed"><Markdown remarkPlugins={[remarkGfm]} disallowedElements={["img", "a", "h1", "h2", "h3"]} unwrapDisallowed>{children}</Markdown></div>
);

function Message({ m, onAdd }: { m: ChatMessage; onAdd: AddDish }) {
  if (m.role === "user") return <div className="ml-auto w-fit max-w-[85%] rounded-xl rounded-br-none bg-leaf px-4 py-2.5 whitespace-pre-wrap text-white">{m.parts.map((p) => (p.kind === "text" ? p.text : "")).join("")}</div>;
  // Only the final search of a turn becomes cards; earlier ones stay in the trace.
  const isSearch = (p: Part) => p.kind === "tool" && p.tool.name === "search_restaurants" && p.tool.status === "ok" && (p.tool.data as SearchResult).results.length > 0;
  const last = m.parts.findLastIndex(isSearch);
  return (
    <div className="space-y-2.5">
      {m.parts.map((p, i) => p.kind === "text" ? <Text key={i}>{p.text}</Text> : p.kind === "error" ? <Notice key={i}>{p.text}</Notice> : p.kind === "notice" ? <Notice key={i} tone="warn">{p.text}</Notice> : (
        <div key={p.tool.id}><Trace tool={p.tool} />{i === last && p.tool.data !== undefined && <div className="mt-2"><Results data={p.tool.data as SearchResult} onAdd={onAdd} /></div>}</div>
      ))}
    </div>
  );
}

const IDEAS = ["Something spicy under ₹300 that arrives in 30 minutes, no peanuts", "What’s the cheapest breakfast near me?", "A light vegetarian dinner for two"];

const Mic = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

const STATUS: Record<VoiceMode["state"], string> = {
  IDLE: "", STOPPING: "Turning the microphone off…", REQUESTING_PERMISSION: "Allow the microphone to start", LISTENING: "Listening…", SPEECH_DETECTED: "Speech detected…",
  PROCESSING_AUDIO: "Transcribing…", TRANSCRIBING: "Transcribing…", SUBMITTING: "Sending…", WAITING_FOR_GENIE: "Genie is responding…", NEEDS_REVIEW: "Paused: check this first", ERROR: "Paused",
};
/** Only what a screen reader should interrupt for: the rest changes with every sentence. */
const ANNOUNCED: Partial<Record<VoiceMode["state"], string>> = { LISTENING: "Voice Mode is on", NEEDS_REVIEW: "Voice Mode is paused. Something needs your answer.", IDLE: "" };

function VoicePanel({ v }: { v: VoiceMode }) {
  const { item } = v;
  const small = "btn btn-quiet !py-1.5";
  return (
    <div className="mx-auto mb-2 max-w-3xl space-y-2 px-4 text-sm">
      {v.active && (
        <div role="group" aria-label="Voice Mode" className="flex items-center gap-2 rounded-lg border border-line bg-card py-1.5 pr-1.5 pl-3">
          <span className={`size-2.5 shrink-0 rounded-full ${item ? "bg-marigold" : v.state === "SPEECH_DETECTED" ? "bg-chilli" : "pulse-dot bg-leaf"}`} />
          <span className="min-w-0 font-semibold leading-tight" data-voice-state={v.state}>{STATUS[v.state]}</span>
          <span aria-hidden="true" className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-mint"><span ref={v.meter} className="block h-full origin-left scale-x-0 bg-leaf" /></span>
          <button type="button" autoFocus className="btn btn-primary ml-auto shrink-0 !py-1.5" onClick={() => v.stop()}>Stop Voice Mode</button>
        </div>
      )}
      {item && (
        <div className="rounded-lg bg-marigold-wash px-3 py-2" role={item.error ? "alert" : undefined}>
          <p>{item.error ?? item.question}</p>
          {item.text && <p className="mt-1 font-semibold break-words">“{item.text}”</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            {item.error ? <button type="button" className={small} onClick={v.retry}>Try again</button> : <button type="button" className={small} onClick={v.approve}>Send</button>}
            {item.text && <button type="button" className={small} onClick={() => v.stop()}>Edit</button>}
            <button type="button" className={small} onClick={v.discard}>Discard</button>
          </div>
        </div>
      )}
      {v.waiting.length > 0 && <p className="text-soft">Next: {v.waiting.map((t) => `“${t}”`).join(", ")}</p>}
      {v.error && <Notice>{v.error}</Notice>}
      {v.note && <p className="text-soft">{v.note}</p>}
      {v.active && !item && !v.waiting.length && !v.note && <p className="text-xs text-soft">What you say is sent when you pause. Your microphone stays on until you stop.</p>}
    </div>
  );
}

export function Chat({ voice, draft, setDraft, messages, streaming, stopping, footnote, onSend, onStop, onReset, onAdd, inline }: {
  /** Null when the server cannot transcribe. */ voice: VoiceMode | null; draft: string; setDraft: (t: string) => void; messages: ChatMessage[]; streaming: boolean; stopping: boolean; footnote: string; onSend: (t: string) => void; onStop: () => void; onReset: () => void; onAdd: AddDish; inline?: ReactNode;
}) {
  const end = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => { if (pinned.current) end.current?.scrollIntoView({ block: "end" }); }, [messages, inline]);
  const field = useRef<HTMLTextAreaElement>(null);
  const starter = useRef<HTMLButtonElement>(null);
  const on = voice?.active ?? false;
  // The button that had the focus is gone after stopping. What was left over is in the text box, ready to be changed.
  const was = useRef(false);
  useEffect(() => { if (was.current && !on) (field.current?.value ? field : starter).current?.focus(); was.current = on; }, [on]);
  const send = (t: string) => { if (!t.trim() || streaming) return; pinned.current = true; onSend(t.trim()); };
  const waiting = streaming && !messages.at(-1)?.parts.length;
  return (
    <>
      <div ref={scroller} className="flex-1 overflow-y-auto" onScroll={() => { const e = scroller.current!; pinned.current = e.scrollHeight - e.scrollTop - e.clientHeight < 80; }}>
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6" role="log" aria-label="Conversation">
          {!messages.length && (
            <div className="pt-6 sm:pt-14">
              <h1 className="text-3xl font-bold text-balance sm:text-4xl">What do you feel like eating?</h1>
              <p className="mt-2 text-soft">Mention a budget, a time, or anything you avoid.</p>
              <ul className="mt-6 space-y-2">{IDEAS.map((t) => <li key={t}><button type="button" className="panel w-full px-4 py-3 text-left hover:border-leaf hover:bg-mint" onClick={() => send(t)}>{t}</button></li>)}</ul>
            </div>
          )}
          {messages.map((m) => <Message key={m.id} m={m} onAdd={onAdd} />)}
          {waiting && <p className="flex items-center gap-2 text-sm text-soft"><span className="pulse-dot size-2 rounded-full bg-marigold" />Thinking</p>}
          {inline}
          <div ref={end} />
        </div>
      </div>
      <form className="border-t border-line bg-paper py-3" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        {voice && <><p role="status" className="sr-only">{ANNOUNCED[voice.state] ?? (on ? "Voice Mode is on" : "")}</p>{(on || voice.error || voice.note) && <VoicePanel v={voice} />}</>}
        <div className="mx-auto flex max-w-3xl items-end gap-2 px-4">
          <textarea ref={field} aria-label="Message Genie" rows={1} maxLength={2000} placeholder="Ask for food, or change your order" value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} className="field field-sizing-content max-h-40 min-h-11 resize-none !text-base" />
          {voice && !on && <button ref={starter} type="button" className="btn btn-quiet h-11 shrink-0 !px-3" aria-label="Start Voice Mode" title="Start Voice Mode" onClick={() => void voice.start()}><Mic /><span className="hidden sm:inline">Voice Mode</span></button>}
          {streaming ? <button type="button" className="btn btn-quiet h-11" disabled={stopping} onClick={onStop}>{stopping ? "Stopping…" : "Stop"}</button> : <button className="btn btn-primary h-11" disabled={!draft.trim()}>Send</button>}
        </div>
        <div className="mx-auto mt-1.5 flex max-w-3xl px-4 items-start justify-between gap-4 text-xs text-soft">
          <p>{footnote}{voice && voice.seconds > 0 && ` Voice: ${voice.seconds.toFixed(0)} s transcribed, about $${voice.costUsd.toFixed(4)}.`}</p>
          {messages.length > 0 && <button type="button" disabled={streaming} onClick={onReset} className="shrink-0 font-semibold text-leaf underline underline-offset-2">New chat</button>}
        </div>
      </form>
    </>
  );
}
