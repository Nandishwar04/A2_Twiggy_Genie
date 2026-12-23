"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RestaurantView, UserView } from "@twiggy/shared";
import { rupees } from "@/lib/client";
import { NO_EXTRA, extraFrom, type Applied } from "@/lib/limits";
import { usePhone, useWide } from "@/lib/media";
import { isActive } from "@/lib/sync";
import { useConversation } from "@/lib/useConversation";
import { useDiscovery } from "@/lib/useDiscovery";
import { useOrdering } from "@/lib/useOrdering";
import { usePlace } from "@/lib/usePlace";
import { useVoiceMode } from "@/lib/voice";
import { CartPanel } from "./Cart";
import { Chat } from "./Chat";
import { Discover } from "./Discover";
import type { Buying } from "./FoodCard";
import { FoodArt } from "./FoodImage";
import { BagIcon, CloseIcon, GenieFace } from "./icons";
import { BottomNav, Header } from "./Nav";
import { PreviewCard } from "./Preview";
import { ConnectDialog, ProfileDialog } from "./Profile";
import { Restaurant } from "./Restaurant";
import { OrderPanel } from "./Tracking";
import { Dialog, Empty, Notice } from "./ui";

const OPEN_KEY = "twiggy_genie_open";

/** The whole signed-in app. It stays mounted while the screens inside it change, because the conversation and Voice Mode live here. */
export function Genie({ initialUser, model, voice }: { initialUser: UserView; model: string | null; voice: boolean }) {
  const [user, setUser] = useState(initialUser);
  const wide = useWide(); const phone = usePhone();
  const { place, go } = usePlace();
  const [genie, setGenie] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState<"profile" | "connect" | null>(null);
  const [draft, setDraft] = useState("");
  // Beside the food the cart is always in view. Anywhere else a failed add has to bring its message with it.
  const o = useOrdering(user, () => { if (!wide) setSheet(true); });
  const c = useConversation({ refresh: o.refresh, onEvent: o.onEvent });
  const talk = useVoiceMode({ send: c.send, busy: c.streaming, leftover: (t) => setDraft((d) => `${d.trimEnd()} ${t}`.trim()) });
  const discovery = useDiscovery(user);

  // On anything but a phone, the panel is still open after a reload.
  useEffect(() => { try { if (sessionStorage.getItem(OPEN_KEY) && !matchMedia("(max-width: 47.99rem)").matches) setGenie(true); } catch { /* storage is blocked */ } }, []);
  const opener = useRef<HTMLElement | null>(null);
  const openGenie = (text = "") => {
    if (!genie) opener.current = document.activeElement as HTMLElement | null;
    if (text) setDraft((d) => d || text);
    setGenie(true);
    try { sessionStorage.setItem(OPEN_KEY, "1"); } catch { /* storage is blocked */ }
  };
  /** Nobody can see what is heard once the panel is gone, so the microphone goes off with it. A reply that is under way carries on. */
  const closeGenie = () => {
    talk.stop(); setGenie(false);
    try { sessionStorage.removeItem(OPEN_KEY); } catch { /* storage is blocked */ }
    requestAnimationFrame(() => { if (opener.current?.isConnected) opener.current.focus(); });
  };
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    // Not after a reload, and not into the text box on a phone, where that would bring up the keyboard.
    if (genie && opener.current) (phone ? panel.current : panel.current?.querySelector("textarea"))?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genie]);

  // Each screen starts at the top, and the food is where it was left.
  const main = useRef<HTMLElement>(null);
  const left = useRef(0);
  const where = place.view === "restaurant" ? place.id : place.view;
  const before = useRef(where);
  useLayoutEffect(() => {
    if (before.current === where) return;
    before.current = where;
    if (main.current) main.current.scrollTop = where === "discover" ? left.current : 0;
    main.current?.focus({ preventScroll: true });
  }, [where]);

  const openPlace = (r: RestaurantView, applied: Applied) => { if (phone && genie) closeGenie(); setSheet(false); go({ view: "restaurant", id: r.restaurant_id, extra: extraFrom(applied, user) }); };
  /** From the cart, whose own restrictions go along. */
  const openCartPlace = (id: string) => { if (phone && genie) closeGenie(); setSheet(false); go({ view: "restaurant", id, extra: o.cart ? extraFrom({ diets: o.cart.restrictions.diets, exclude_allergens: o.cart.restrictions.allergens }, user) : NO_EXTRA }); };
  const home = () => { setSheet(false); go({ view: "discover" }); };
  const openOrder = () => { if (phone && genie) closeGenie(); setSheet(false); go({ view: "order" }); };

  const buying: Buying = { cart: o.cart, busy: o.busy || c.streaming, onAdd: o.add, onQuantity: o.setQuantity };
  const items = o.cart?.item_count ?? 0;
  const showOrder = !!o.order && !o.preview && (isActive(o.order) ? !items : true);
  const orderPage = place.view === "order" && !!o.order;
  const orderPanel = (full: boolean) => <OrderPanel order={o.order!} full={full} onUpdate={o.updateOrder} onDismiss={() => { o.dropOrder(); if (place.view === "order") home(); }} onOpen={full ? undefined : openOrder} />;
  const side = (titled: boolean) => (
    <>
      {o.error && <div className="mb-4"><Notice>{o.error}</Notice></div>}
      {o.preview ? <PreviewCard titled={titled} key={o.preview.confirmation_id} preview={o.preview} onBack={o.dropPreview} onRefresh={o.review} onPlaced={(x) => { o.placed(x); if (!wide) openOrder(); }} onStale={o.stale} />
        : showOrder && !orderPage ? orderPanel(false)
        : <CartPanel titled={titled} cart={o.cart} busy={buying.busy} onReview={o.review} onQuantity={o.setQuantity} onClear={o.clear} onOpen={openCartPlace} />}
    </>
  );
  const summary = o.preview ? `Review order, ${rupees(o.preview.total)}` : showOrder && !orderPage ? "Track order" : items ? `Cart, ${items} ${items === 1 ? "item" : "items"}, ${rupees(o.cart!.total)}` : null;
  const covered = phone && genie;
  const nav = { genie, answering: c.streaming, items, order: showOrder, onHome: home, onGenie: () => (genie ? closeGenie() : openGenie()), onCart: () => (showOrder ? openOrder() : setSheet(true)), onProfile: () => setDialog("profile") };

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Header {...nav} user={user} inert={covered} />
      <p role="status" className="sr-only">{o.said}</p>
      <div className="flex min-h-0 flex-1">
        <main id="food" ref={main} tabIndex={-1} inert={covered} onScroll={(e) => { if (where === "discover") left.current = e.currentTarget.scrollTop; }} className="relative min-w-0 flex-1 overflow-y-auto outline-none">
          {place.view === "restaurant" ? <Restaurant key={place.id} id={place.id} extra={place.extra} user={user} buying={buying} onBack={home} onExtra={(extra) => go({ view: "restaurant", id: place.id, extra })} onProfile={nav.onProfile} />
            : place.view === "order" ? <div className="@container mx-auto w-full max-w-5xl px-4 py-5 md:px-6">{o.order ? orderPanel(true) : <Empty art={<FoodArt shape="thali" />} title="No order to follow" action={<button type="button" className="btn btn-primary" onClick={home}>Find some food</button>}>Once you place one, its progress shows up here.</Empty>}</div>
            : <Discover d={discovery} user={user} buying={buying} genie={model !== null} onOpen={openPlace} onAsk={openGenie} onProfile={nav.onProfile} />}
        </main>

        {genie && (
          <section id="genie" ref={panel} tabIndex={-1} aria-label="Genie" onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) closeGenie(); }}
            className="flex w-[25rem] shrink-0 flex-col border-l border-line bg-canvas outline-none max-md:fixed max-md:inset-0 max-md:z-40 max-md:w-full max-md:animate-sheet max-md:border-0">
            <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface py-1.5 pr-2 pl-4">
              <GenieFace className="size-8" /><h2 className="text-h3 font-bold">Genie</h2>
              {summary && <button type="button" onClick={() => setSheet(true)} aria-label={summary} className="btn btn-quiet ml-auto min-w-0 !rounded-full wide:hidden"><BagIcon />{o.preview ? "Review" : showOrder ? "Order" : items}</button>}
              <button type="button" aria-label="Close Genie" onClick={closeGenie} className={`btn-icon ${summary ? "wide:ml-auto" : "ml-auto"}`}><CloseIcon /></button>
            </div>
            {!model && <div className="p-4 pb-0"><Notice tone="warn">Chat needs an LLM key. Set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env and restart. You can still browse and order.</Notice></div>}
            <Chat voice={voice && model ? talk : null} draft={draft} setDraft={setDraft} messages={c.messages} streaming={c.streaming} stopping={c.stopping} stats={c.stats} onSend={(t) => { if (c.type(t)) setDraft(""); }} onStop={() => void c.stop()} onReset={c.reset} buying={buying} onOpen={openPlace}
              inline={!wide && !sheet && o.preview && !c.streaming ? <div className="panel p-4">{side(true)}</div> : null} />
          </section>
        )}
        <aside aria-label="Cart and order" className="hidden w-[22.5rem] shrink-0 overflow-y-auto border-l border-line bg-surface p-5 wide:block">{wide && side(true)}</aside>
      </div>
      {summary && !covered && <button type="button" className="btn btn-primary btn-lg shrink-0 !rounded-none wide:hidden" onClick={() => (showOrder ? openOrder() : setSheet(true))}><BagIcon />{summary}</button>}
      <BottomNav {...nav} at={place.view === "order" ? "order" : "food"} inert={covered} />

      {/* Only when there is no room for the cart: a modal that nobody can see would block the page. */}
      {sheet && !wide && <Dialog title={o.preview ? "Check your order" : showOrder && !orderPage ? "Your order" : "Your cart"} kind="sheet" onClose={() => setSheet(false)}>{side(false)}</Dialog>}
      {o.swap && (
        <Dialog title="Start a new cart?" onClose={o.dropSwap}>
          <p>An order can only come from one restaurant. Adding {o.swap.dish.name} will remove what you have from {o.cart?.restaurant?.name}.</p>
          <div className="mt-5 flex flex-wrap gap-2"><button type="button" className="btn btn-primary btn-lg flex-1" onClick={() => void o.add(o.swap!.dish, o.swap!.applied, true)}>Start new cart</button><button type="button" className="btn btn-quiet btn-lg flex-1" onClick={o.dropSwap}>Keep my cart</button></div>
        </Dialog>
      )}
      {dialog === "profile" && <ProfileDialog user={user} onClose={() => setDialog(null)} onConnect={() => setDialog("connect")} onSaved={(u) => { setUser(u); setDialog(null); o.dropPreview(); void o.refreshCart(); }} />}
      {dialog === "connect" && <ConnectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
