"use client";
import { useEffect, useRef, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { RestaurantView, SearchResult } from "@twiggy/shared";
import { openingText } from "@/lib/hours";
import type { Applied } from "@/lib/limits";
import type { ChatMessage, Part, ToolTrace } from "@/lib/types";
import type { VoiceMode } from "@/lib/voice";
import { FoodRow, type Buying } from "./FoodCard";
import { CheckIcon, GenieFace, MicIcon } from "./icons";
import { Rating } from "./RestaurantCard";
import { Notice } from "./ui";
import { ANNOUNCED, VoicePanel } from "./Voice";

type Open = (place: RestaurantView, applied: Applied) => void;
const VERBS: Record<string, [string, string]> = {
  search_restaurants: ["Searching restaurants", "Searched restaurants"], get_menu: ["Reading a menu", "Read a menu"], add_to_cart: ["Updating the cart", "Updated the cart"],
  view_cart: ["Checking the cart", "Checked the cart"], preview_order: ["Preparing the preview", "Prepared the preview"], place_order: ["Placing the order", "Placed the order"],
  track_order: ["Checking the order", "Checked the order"], cancel_order: ["Cancelling the order", "Cancelled the order"],
};

/** What Genie did, in words. The technical side opens on request. */
function Trace({ tool: t }: { tool: ToolTrace }) {
  const [now, done] = VERBS[t.name] ?? [t.name, t.name];
  const label = t.status === "running" ? now : t.status === "ok" ? done : `${now}: ${t.status === "blocked" ? "held back" : "not possible"}`;
  return (
    <details className="group text-sm">
      <summary className="flex min-h-11 w-fit max-w-full list-none items-center gap-2 rounded-control pr-2 text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        {t.status === "ok" ? <CheckIcon className="size-4 text-success" /> : <span aria-hidden="true" className={`mx-1 size-2.5 shrink-0 rounded-full ${t.status === "running" ? "pulse-dot bg-mango" : "bg-error"}`} />}
        <span className="truncate font-medium">{label}</span>
        <span className="underline underline-offset-4 group-open:hidden">Details</span>
      </summary>
      <div className="mb-2 space-y-2 rounded-control border border-line bg-sunken p-3 text-xs">
        <p><code>{t.name}</code>{t.ms !== undefined && `, ${t.ms} ms`}</p>
        <p className="font-bold">Sent</p><pre className="overflow-x-auto whitespace-pre-wrap">{JSON.stringify(t.args, null, 2)}</pre>
        {t.status !== "running" && <><p className="font-bold">{t.error ? `Refused (${t.error.code})` : "Received"}</p><pre className="max-h-60 overflow-auto whitespace-pre-wrap">{t.error ? t.error.message : JSON.stringify(t.data, null, 2)}</pre></>}
      </div>
    </details>
  );
}

/** Model output never gets to render images, links or raw HTML. */
const Text = ({ children }: { children: string }) => (
  <div className="prose-chat max-w-prose leading-relaxed"><Markdown remarkPlugins={[remarkGfm]} disallowedElements={["img", "a", "h1", "h2", "h3"]} unwrapDisallowed>{children}</Markdown></div>
);

const Results = ({ data, buying, onOpen }: { data: SearchResult; buying: Buying; onOpen: Open }) => (
  <div className="space-y-3">
    {data.results.map((r) => (
      <section key={r.restaurant_id} aria-label={r.name} className="panel px-3.5 pt-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0"><h3 className="text-card font-bold">{r.name}</h3><p className="text-sm text-muted">{[r.area, `${r.distance_km} km`, !r.is_open && openingText(r)].filter(Boolean).join(", ")}</p></div>
          <Rating value={r.rating} />
        </div>
        <button type="button" className="link text-sm" aria-label={`Open the menu of ${r.name}`} onClick={() => onOpen(r, data.applied)}>Open the menu</button>
        <ul className="divide-y divide-line border-t border-line">{r.dishes.map((d) => <FoodRow key={d.dish_id} open={r.is_open} dish={d} applied={data.applied} buying={buying} />)}</ul>
      </section>
    ))}
  </div>
);

function Message({ m, buying, onOpen }: { m: ChatMessage; buying: Buying; onOpen: Open }) {
  if (m.role === "user") return <div className="leaf ml-auto w-fit max-w-[85%] bg-primary px-4 py-2.5 break-words whitespace-pre-wrap text-on-primary">{m.parts.map((p) => (p.kind === "text" ? p.text : "")).join("")}</div>;
  // Only the final search of a turn becomes cards; earlier ones stay in the trace.
  const isSearch = (p: Part) => p.kind === "tool" && p.tool.name === "search_restaurants" && p.tool.status === "ok" && (p.tool.data as SearchResult).results.length > 0;
  const last = m.parts.findLastIndex(isSearch);
  return (
    <div className="space-y-2">
      {m.parts.map((p, i) => p.kind === "text" ? <Text key={i}>{p.text}</Text> : p.kind === "error" ? <Notice key={i}>{p.text}</Notice> : p.kind === "notice" ? <Notice key={i} tone="warn">{p.text}</Notice> : (
        <div key={p.tool.id}><Trace tool={p.tool} />{i === last && p.tool.data !== undefined && <Results data={p.tool.data as SearchResult} buying={buying} onOpen={onOpen} />}</div>
      ))}
    </div>
  );
}

const IDEAS = ["Something spicy under ₹300 that arrives in 30 minutes, no peanuts", "What’s the cheapest breakfast near me?", "A light vegetarian dinner for two"];

export function Chat({ voice, draft, setDraft, messages, streaming, stopping, stats, onSend, onStop, onReset, buying, onOpen, inline }: {
  /** Null when the server cannot transcribe. */ voice: VoiceMode | null; draft: string; setDraft: (t: string) => void; messages: ChatMessage[]; streaming: boolean; stopping: boolean; stats: string; onSend: (t: string) => void; onStop: () => void; onReset: () => void; buying: Buying; onOpen: Open; inline?: ReactNode;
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
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" onScroll={() => { const e = scroller.current!; pinned.current = e.scrollHeight - e.scrollTop - e.clientHeight < 80; }}>
        <div className="space-y-5 px-4 py-5" role="log" aria-label="Conversation">
          {!messages.length && (
            <div>
              <GenieFace className="size-20" />
              <p className="display mt-3 text-h1">What do you feel like eating?</p>
              <p className="mt-1.5 text-muted">Mention a budget, a time, or anything you avoid.</p>
              <ul className="mt-5 space-y-2">{IDEAS.map((t) => <li key={t}><button type="button" className="leaf-left min-h-12 w-full border border-control bg-surface px-4 py-3 text-left font-medium hover:bg-tint hover:text-on-tint" onClick={() => send(t)}>{t}</button></li>)}</ul>
            </div>
          )}
          {messages.map((m) => <Message key={m.id} m={m} buying={buying} onOpen={onOpen} />)}
          {waiting && <p className="flex items-center gap-2 text-sm font-medium text-muted"><span className="pulse-dot size-2.5 rounded-full bg-mango" />Thinking</p>}
          {inline}
          <div ref={end} />
        </div>
      </div>
      <form aria-label="Talk to Genie" className="shrink-0 border-t border-line bg-surface pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        {voice && <><p role="status" className="sr-only">{ANNOUNCED[voice.state] ?? (on ? "Voice Mode is on" : "")}</p>{(on || voice.error || voice.note) && <VoicePanel v={voice} />}</>}
        <div className="flex items-end gap-2 px-4">
          <textarea ref={field} aria-label="Message Genie" rows={1} maxLength={2000} placeholder="Ask for food…" value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} className="field field-sizing-content max-h-40 min-w-0 flex-1 resize-none" />
          {voice && !on && <button ref={starter} type="button" className="grid size-12 shrink-0 place-items-center rounded-full bg-papaya text-on-accent transition duration-[120ms] hover:brightness-105 active:scale-95" aria-label="Start Voice Mode" title="Start Voice Mode" onClick={() => void voice.start()}><MicIcon className="size-6" /></button>}
          {streaming ? <button type="button" className="btn btn-quiet btn-lg shrink-0" disabled={stopping} onClick={onStop}>{stopping ? "Stopping…" : "Stop"}</button> : <button className="btn btn-primary btn-lg shrink-0" disabled={!draft.trim()}>Send</button>}
        </div>
        <div className="flex items-start justify-between gap-3 px-4 pt-1 text-[0.8125rem] text-muted">
          <div className="min-w-0 py-1.5">
            <p>Nothing is ordered until you confirm.{voice && voice.seconds > 0 && ` Voice: ${voice.seconds.toFixed(0)} s transcribed, about $${voice.costUsd.toFixed(4)}.`}</p>
            {stats && <details><summary className="inline-flex min-h-11 items-center underline underline-offset-4">About the last reply</summary><p>{stats}</p></details>}
          </div>
          {messages.length > 0 && <button type="button" disabled={streaming} onClick={onReset} className="link shrink-0 text-sm disabled:opacity-55">New chat</button>}
        </div>
      </form>
    </>
  );
}
