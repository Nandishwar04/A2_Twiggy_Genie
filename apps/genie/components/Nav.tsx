"use client";
import type { ReactNode } from "react";
import type { UserView } from "@twiggy/shared";
import { BagIcon, GenieFace, PinIcon, SearchIcon, UserIcon } from "./icons";
import { ThemeButton } from "./ThemePicker";
import { Logo } from "./ui";

interface NavProps { user: UserView; genie: boolean; /** Genie is answering. */ answering: boolean; items: number; order: boolean; onHome: () => void; onGenie: () => void; onCart: () => void; onProfile: () => void }

export function Header({ user, genie, answering, items, order, onHome, onGenie, onCart, onProfile, inert }: NavProps & { inert: boolean }) {
  return (
    <header inert={inert} className="z-20 flex shrink-0 items-center gap-1 border-b border-line bg-surface px-4 py-2 md:gap-2 md:px-6">
      <a href="#food" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded-control focus:bg-primary focus:px-4 focus:py-3 focus:text-on-primary">Skip to the food</a>
      <button type="button" onClick={onHome} aria-label="Twiggy, all food" className="flex min-h-11 items-center rounded-control"><Logo /></button>
      <button type="button" onClick={onProfile} aria-label={`Delivering in ${user.city}. Change your address`} className="ml-auto flex min-h-11 min-w-0 items-center gap-1.5 rounded-full px-3 text-left hover:bg-tint hover:text-on-tint md:ml-3">
        <PinIcon className="size-5 text-primary" /><span className="min-w-0 leading-tight"><span className="block truncate text-sm font-bold">{user.city}</span>{user.address && <span className="hidden max-w-48 truncate text-[0.8125rem] text-muted md:block">{user.address}</span>}</span>
      </button>
      <div className="flex items-center gap-1 md:ml-auto">
        <button type="button" aria-expanded={genie} aria-controls="genie" onClick={onGenie} className={`btn hidden !rounded-full md:inline-flex ${genie ? "bg-tint text-on-tint" : "bg-lime text-on-accent hover:brightness-95"}`}><GenieFace className={`size-6 ${answering ? "pulse-dot" : ""}`} />Ask Genie</button>
        <button type="button" onClick={onCart} className="btn btn-quiet hidden !rounded-full md:inline-flex wide:hidden"><BagIcon />{order ? "Order" : `Cart (${items})`}</button>
        <ThemeButton />
        <button type="button" onClick={onProfile} className="hidden min-h-11 items-center gap-1.5 rounded-full px-3 text-[0.9375rem] font-bold hover:bg-tint hover:text-on-tint md:flex"><UserIcon />{user.name.split(" ")[0]}</button>
      </div>
    </header>
  );
}

/** Phones only. */
export function BottomNav({ genie, answering, items, order, onHome, onGenie, onCart, onProfile, at, inert }: Omit<NavProps, "user"> & { at: "food" | "order"; inert: boolean }) {
  const item = (label: string, art: ReactNode, onClick: () => void, on = false, name = label) => (
    <li className="flex-1"><button type="button" onClick={onClick} aria-label={name} aria-current={on ? "page" : undefined} className={`relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[0.8125rem] font-bold ${on ? "text-primary" : "text-muted"}`}>
      {on && <span aria-hidden="true" className="absolute top-0 h-1 w-8 rounded-b-full bg-primary" />}{art}{label}</button></li>
  );
  return (
    <nav aria-label="Main" inert={inert} className="shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="flex">
        {item("Discover", <SearchIcon className="size-6" />, onHome, at === "food" && !genie)}
        {item("Genie", <GenieFace className={`size-6 ${answering ? "pulse-dot" : ""}`} />, onGenie, genie)}
        {item(order ? "Order" : "Cart", <span className="relative"><BagIcon className="size-6" />{(items > 0 || order) && <span aria-hidden="true" className="absolute -top-1.5 -right-2.5 grid h-5 min-w-5 place-items-center rounded-full bg-papaya px-1 text-xs text-on-accent">{order ? "!" : items}</span>}</span>, onCart, at === "order", order ? "Order" : `Cart with ${items} ${items === 1 ? "item" : "items"}`)}
        {item("Profile", <UserIcon className="size-6" />, onProfile)}
      </ul>
    </nav>
  );
}
