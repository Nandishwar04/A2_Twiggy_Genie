"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CartView, DishView, OrderView, PreviewView, SearchResult, UserView } from "@twiggy/shared";
import { ActionError, errorText, http, rupees, tool } from "@/lib/client";
import type { Sent } from "@/lib/session";
import { describes, newerOrder } from "@/lib/sync";
import { applyEvent, mergeHistory, questionFor, replyFor, type ChatMessage, type History, type StreamEvent } from "@/lib/types";
import { useVoiceMode } from "@/lib/voice";
import { Chat } from "./Chat";
import { CartPanel, OrderPanel, PreviewCard, isActive } from "./Checkout";
import { Browse } from "./Dishes";
import { ProfileFields } from "./ProfileFields";
import { Dialog, Logo, Notice } from "./ui";

export function Genie({ initialUser, model, voice }: { initialUser: UserView; model: string | null; voice: boolean }) {
  const [user, setUser] = useState(initialUser);
  const [tab, setTab] = useState<"chat" | "browse">(model ? "chat" : "browse");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversation, setConversation] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [footnote, setFootnote] = useState("Genie always shows you the full order before anything is placed.");
  const [cart, putCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState(false);
  const [cartError, setCartError] = useState("");
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState<"profile" | "connect" | null>(null);
  const [swap, setSwap] = useState<{ dish: DishView; applied: SearchResult["applied"] } | null>(null);
  const [draft, setDraft] = useState("");
  /** Set for as long as a message is being answered, without waiting for React, so that a typed and a spoken message cannot both start. */
  const answering = useRef(false);
  const current = useRef<{ turn: string; ctl: AbortController } | null>(null);
  /** Goes up with "New chat", so that history requested before it is ignored. */
  const chat = useRef(0);

  /** Every cart from the server comes through here. Versions only go up, so a late older answer is ignored, and a preview that no longer describes the cart goes away. */
  const cartVersion = useRef(-1);
  const setCart = useCallback((c: CartView) => {
    if (c.cart_version < cartVersion.current) return;
    cartVersion.current = c.cart_version;
    putCart(c);
    setPreview((p) => (p && describes(p, c) ? p : null));
  }, []);
  const refreshCart = useCallback(async () => { try { setCart(await tool<CartView>("view_cart")); } catch (e) { setCartError(errorText(e)); } }, [setCart]);
  /** Reads the cart and the latest order from the server, whatever this page believes. */
  const refresh = useCallback(async () => {
    const latest = tool<OrderView>("track_order").then((o) => setOrder((now) => (isActive(o) || now?.order_id === o.order_id ? newerOrder(now, o) : now))).catch(() => { /* no orders yet */ });
    await Promise.all([refreshCart(), latest]);
  }, [refreshCart]);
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

  // Follow an active order until it reaches the door.
  const tracking = order && isActive(order) ? order.order_id : null;
  useEffect(() => {
    if (!tracking) return;
    const t = setInterval(() => { tool<OrderView>("track_order", { order_id: tracking }).then((o) => setOrder((now) => (now?.order_id === tracking ? newerOrder(now, o) : now))).catch(() => {}); }, 4000);
    return () => clearInterval(t);
  }, [tracking]);

  const cartChanged = (c: CartView) => { setCart(c); setPreview(null); setCartError(""); if (c.items.length) setOrder((o) => (o && isActive(o) ? o : null)); };
  const mutate = async (fn: () => Promise<void>) => { setBusy(true); setCartError(""); try { await fn(); } catch (e) { setCartError(errorText(e)); } finally { setBusy(false); } };

  const add = async (dish: DishView, applied: SearchResult["applied"], replace = false) => {
    try {
      // Carry the restrictions of the search it came from ("no peanuts") into the cart.
      const extraDiet = applied.diets.find((d) => d !== user.diet);
      cartChanged(await tool<CartView>("add_to_cart", { dish_id: dish.dish_id, exclude_allergens: applied.exclude_allergens, ...(extraDiet ? { diet: extraDiet } : {}), ...(replace ? { replace_cart: true } : {}) }));
      setSwap(null);
    } catch (e) {
      if (e instanceof ActionError && e.code === "RESTAURANT_MISMATCH") setSwap({ dish, applied });
      else { setCartError(errorText(e)); setSheet(true); }
    }
  };
  const doPreview = () => mutate(async () => setPreview(await tool<PreviewView>("preview_order")));
  const placed = (o: OrderView) => { setPreview(null); setOrder(o); void refreshCart(); };

  const onEvent = (e: StreamEvent) => {
    if (e.type === "tool_end" && e.ok) {
      if (e.name === "add_to_cart") cartChanged(e.data as CartView);
      if (e.name === "view_cart") setCart(e.data as CartView);
      if (e.name === "preview_order") { setPreview(e.data as PreviewView); setOrder((o) => (o && isActive(o) ? o : null)); }
      if (e.name === "place_order") placed(e.data as OrderView);
      if (e.name === "track_order" || e.name === "cancel_order") setOrder(e.data as OrderView);
    }
    const s = e.type === "done" && e.status === "COMPLETED" ? e.stats : undefined;
    if (s) setFootnote(`Last reply: ${s.toolCalls} tool ${s.toolCalls === 1 ? "call" : "calls"}, ${(s.ms / 1000).toFixed(1)} s, ${s.tokens.toLocaleString("en-IN")} tokens${s.costUsd !== null ? `, about $${s.costUsd.toFixed(4)}` : ""}.`);
  };

  /** Every message goes through here, typed or spoken. Sending again with the same `turn` replaces the first try on the page, and the server accepts it only once. */
  const send = async (text: string, turn: string = crypto.randomUUID(), accepted?: () => void): Promise<Sent> => {
    if (answering.current) return "busy";
    answering.current = true;
    const reply = replyFor(turn);
    setMessages((m) => [...m.filter((x) => x.turn !== turn), questionFor(turn, text), reply]);
    setStreaming(true);
    const push = (e: StreamEvent) => { setMessages((m) => m.map((x) => (x.id === reply.id ? applyEvent(x, e) : x))); onEvent(e); };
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
  const talk = useVoiceMode({ send, busy: streaming, leftover: (t) => setDraft((d) => `${d.trimEnd()} ${t}`.trim()) });

  /** The reply keeps streaming until the server says how it ended: whatever had already been done is shown, never hidden. */
  const stop = async () => {
    const c = current.current;
    if (!c) return;
    setStopping(true);
    try { await http("POST", "/api/chat/stop", { turn_id: c.turn }); } catch { c.ctl.abort(); }
  };

  const showOrder = order && !preview && (isActive(order) ? !cart?.items.length : true);
  const side = preview
    ? <PreviewCard key={preview.confirmation_id} preview={preview} onBack={() => setPreview(null)} onRefresh={doPreview} onPlaced={placed} onStale={(m) => { setPreview(null); setCartError(m); void refreshCart(); }} />
    : showOrder ? <OrderPanel order={order} onUpdate={(o) => setOrder((now) => newerOrder(now, o))} onDismiss={() => setOrder(null)} />
    : <CartPanel cart={cart} busy={busy || streaming} error={cartError} onPreview={doPreview}
        onQuantity={(dish_id, quantity) => mutate(async () => cartChanged(await tool<CartView>("add_to_cart", { dish_id, quantity, mode: "set" })))} />;
  const summary = preview ? `Review order, ${rupees(preview.total)}` : showOrder ? "Track order" : cart?.items.length ? `Cart, ${cart.item_count} ${cart.item_count === 1 ? "item" : "items"}, ${rupees(cart.total)}` : "Cart is empty";

  const tabClass = (t: string) => `rounded-md px-3 py-1.5 text-sm font-semibold ${tab === t ? "bg-mint text-leaf-deep" : "text-soft hover:text-ink"}`;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-2 border-b border-line bg-card px-4 py-2.5 sm:gap-4">
        <Logo />
        <div role="tablist" aria-label="View" className="flex gap-1">
          <button type="button" role="tab" aria-selected={tab === "chat"} className={tabClass("chat")} onClick={() => setTab("chat")}>Genie</button>
          <button type="button" role="tab" aria-selected={tab === "browse"} className={tabClass("browse")} onClick={() => { talk.stop(); setTab("browse"); }}>Browse</button>
        </div>
        <div className="ml-auto flex items-center gap-1 text-sm font-semibold sm:gap-2">
          <button type="button" className="hidden rounded-md px-2 py-1.5 text-soft hover:bg-mint sm:block" onClick={() => setDialog("connect")}>Connect apps</button>
          <button type="button" className="rounded-md px-2 py-1.5 hover:bg-mint" onClick={() => setDialog("profile")}>{user.name.split(" ")[0]}</button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          {tab === "browse" ? <Browse onAdd={add} /> : (
            <>
              {!model && <div className="mx-auto mt-4 w-full max-w-3xl px-4"><Notice tone="warn">Chat needs an LLM key. Set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env and restart. You can still browse and order.</Notice></div>}
              <Chat voice={voice && model ? talk : null} draft={draft} setDraft={setDraft} messages={messages} streaming={streaming} stopping={stopping} footnote={footnote} onSend={(t) => { if (answering.current) return; setDraft(""); void send(t); }} onStop={() => void stop()} onAdd={add}
                onReset={() => void http<{ id: string }>("POST", "/api/conversation").then((c) => { chat.current++; setConversation(c.id); setMessages([]); })}
                inline={preview && !streaming ? <div className="panel p-4 lg:hidden">{side}</div> : null} />
            </>
          )}
        </main>
        <aside aria-label="Cart and order" className="hidden w-[23rem] shrink-0 overflow-y-auto border-l border-line bg-card p-5 lg:block">{side}</aside>
      </div>
      <button type="button" className="border-t border-leaf-deep bg-leaf px-4 py-3 text-sm font-semibold text-white lg:hidden" onClick={() => setSheet(true)}>{summary}</button>

      {sheet && <div className="lg:hidden"><Dialog title="Your order" onClose={() => setSheet(false)}>{side}</Dialog></div>}
      {swap && (
        <Dialog title="Start a new cart?" onClose={() => setSwap(null)}>
          <p className="text-sm">An order can only come from one restaurant. Adding {swap.dish.name} will remove what you have from {cart?.restaurant?.name}.</p>
          <div className="mt-4 flex gap-2"><button type="button" className="btn btn-primary flex-1" onClick={() => void add(swap.dish, swap.applied, true)}>Start new cart</button><button type="button" className="btn btn-quiet flex-1" onClick={() => setSwap(null)}>Keep my cart</button></div>
        </Dialog>
      )}
      {dialog === "profile" && <ProfileDialog user={user} onClose={() => setDialog(null)} onSaved={(u) => { setUser(u); setDialog(null); setPreview(null); void refreshCart(); }} />}
      {dialog === "connect" && <ConnectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function ProfileDialog({ user, onClose, onSaved }: { user: UserView; onClose: () => void; onSaved: (u: UserView) => void }) {
  const [value, setValue] = useState({ name: user.name, city: user.city, address: user.address, diet: user.diet as string, allergens: user.allergens, budget: user.budget });
  const [error, setError] = useState("");
  return (
    <Dialog title="Your profile" onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); try { onSaved((await http<{ user: UserView }>("PATCH", "/api/profile", value)).user); } catch (x) { setError(errorText(x)); } }}>
        <ProfileFields value={value} onChange={setValue} />
        <p className="text-xs text-soft">Genie can’t change these. Dishes without confirmed allergen information are hidden if you list an allergy.</p>
        {error && <Notice>{error}</Notice>}
        <div className="flex gap-2"><button className="btn btn-primary flex-1">Save</button><button type="button" className="btn btn-quiet" onClick={() => void http("DELETE", "/api/session").then(() => window.location.assign("/login"))}>Sign out</button></div>
      </form>
    </Dialog>
  );
}

function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState("");
  const [copied, setCopied] = useState(false);
  const config = JSON.stringify({ mcpServers: { twiggy: { url: `${typeof window === "undefined" ? "" : window.location.origin}/mcp`, headers: { Authorization: `Bearer ${token || "<token>"}` } } } }, null, 2);
  return (
    <Dialog title="Connect other apps" onClose={onClose}>
      <p className="text-sm text-soft">Cursor and other MCP clients can order for you with the same rules. This configuration contains your personal token, which works for seven days. Keep it private.</p>
      {!token ? <button type="button" className="btn btn-primary mt-4 w-full" onClick={() => void http<{ token: string }>("POST", "/api/profile").then((r) => setToken(r.token))}>Show my configuration</button> : (
        <><pre className="mt-4 max-h-52 overflow-auto rounded-lg bg-paper p-3 text-xs break-all whitespace-pre-wrap">{config}</pre>
          <button type="button" className="btn btn-quiet mt-3 w-full" onClick={() => void navigator.clipboard.writeText(config).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button></>
      )}
    </Dialog>
  );
}
