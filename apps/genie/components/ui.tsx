"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { AlertIcon, CheckIcon, CloseIcon, MinusIcon, PlusIcon } from "./icons";

export function Logo({ onHero = false }: { onHero?: boolean }) {
  return (
    <span className="display inline-flex items-center gap-1.5 text-2xl">
      <svg width="28" height="28" viewBox="0 0 26 26" fill="none" aria-hidden="true">
        <path d="M13 24V10" stroke={onHero ? "var(--color-lime)" : "var(--color-primary)"} strokeWidth="2.8" strokeLinecap="round" />
        <path d="M13 13C13 7 8 4 2.5 4 2.5 10 7 13 13 13Z" fill={onHero ? "var(--color-lime)" : "var(--color-primary)"} />
        <path d="M13 18c0-5 4-8 10-8 0 5.500-4.500 8-10 8Z" fill="var(--color-papaya)" />
      </svg>
      Twiggy
    </span>
  );
}

const MARKS: Record<string, { color: string; label: string; short: string }> = {
  VEG: { color: "var(--color-mark-veg)", label: "Vegetarian", short: "Veg" }, JAIN: { color: "var(--color-mark-veg)", label: "Jain", short: "Jain" }, EGG: { color: "var(--color-mark-egg)", label: "Contains egg", short: "Egg" },
  NONVEG: { color: "var(--color-mark-nonveg)", label: "Non-vegetarian", short: "Non-veg" }, UNKNOWN: { color: "var(--color-mark-unknown)", label: "Diet not stated", short: "Diet not stated" },
};
/** The square-and-dot mark printed on food packaging in India, always on white so that its colours stay true in the dark theme. */
export function DietMark({ diet, named = false }: { diet: string; /** Also in words. */ named?: boolean }) {
  const m = MARKS[diet] ?? MARKS.UNKNOWN!;
  const mark = (
    <span {...(named ? { "aria-hidden": true } : { role: "img", "aria-label": m.label, title: m.label })} className="inline-grid size-5 shrink-0 place-items-center rounded-[5px] border-2 bg-plate" style={{ borderColor: m.color }}>
      {diet === "JAIN" ? <span className="text-[11px] leading-none font-bold" style={{ color: m.color }}>J</span>
        : diet === "UNKNOWN" ? <span className="text-[11px] leading-none font-bold" style={{ color: m.color }}>?</span>
        : <span className={`size-2.5 ${diet === "NONVEG" ? "[clip-path:polygon(50%_0,100%_100%,0_100%)]" : "rounded-full"}`} style={{ background: m.color }} />}
    </span>
  );
  return named ? <span className="inline-flex items-center gap-1.5">{mark}{m.short}</span> : mark;
}

export const Notice = ({ tone = "bad", children }: { tone?: "bad" | "warn" | "good"; children: ReactNode }) => (
  <p role={tone === "bad" ? "alert" : undefined} className={`flex items-start gap-2.5 rounded-control px-3.5 py-3 text-sm font-medium ${tone === "bad" ? "bg-error-wash text-error" : tone === "warn" ? "bg-warning-wash text-ink" : "bg-success-wash text-ink"}`}>
    {tone === "good" ? <CheckIcon className="mt-px size-4.5 text-success" /> : <AlertIcon className={`mt-px size-4.5 ${tone === "warn" ? "text-warning" : ""}`} />}
    <span className="min-w-0 break-words">{children}</span>
  </p>
);

const BADGES = { good: "bg-success-wash text-success", warn: "bg-warning-wash text-warning", bad: "bg-error-wash text-error", plain: "bg-sunken text-ink", brand: "bg-tint text-on-tint", lime: "bg-lime text-on-accent" };
export const Badge = ({ tone = "plain", children }: { tone?: keyof typeof BADGES; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.8125rem] leading-4 font-bold ${BADGES[tone]}`}>{children}</span>
);

/** A filter that is on or off. The tick means that it does not depend on colour alone. */
export const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-bold whitespace-nowrap transition-colors duration-[120ms] ${on ? "border-on-accent bg-lime text-on-accent" : "border-control bg-surface text-ink hover:bg-tint hover:text-on-tint"}`}>
    {on && <CheckIcon className="size-4" />}{children}
  </button>
);

/** Changes only once the server has answered: it shows the quantity it is given and never guesses the next one. */
export function Stepper({ name, quantity, busy, onChange, tone = "plain" }: { name: string; quantity: number; busy: boolean; onChange: (q: number) => void; tone?: "plain" | "brand" }) {
  const b = "grid size-11 place-items-center rounded-full disabled:cursor-not-allowed disabled:opacity-50";
  const hover = tone === "brand" ? "hover:not-disabled:bg-primary-hover" : "hover:not-disabled:bg-tint";
  return (
    <div role="group" aria-label={`Quantity of ${name}`} aria-busy={busy} className={`inline-flex shrink-0 items-center rounded-full ${tone === "brand" ? "animate-pop bg-primary text-on-primary" : "border border-control bg-surface"}`}>
      <button type="button" disabled={busy} className={`${b} ${hover}`} aria-label="One fewer" onClick={() => onChange(quantity - 1)}><MinusIcon className="size-4" /></button>
      <span className="min-w-5 text-center font-bold tabular-nums">{quantity}</span>
      <button type="button" disabled={busy || quantity >= 20} className={`${b} ${hover}`} aria-label="One more" onClick={() => onChange(quantity + 1)}><PlusIcon className="size-4" /></button>
    </div>
  );
}

export const Skeleton = ({ className = "" }: { className?: string }) => <span aria-hidden="true" className={`pulse-dot block rounded-control bg-sunken ${className}`} />;

export const Empty = ({ art, title, children, action }: { art: ReactNode; title: string; children: ReactNode; action?: ReactNode }) => (
  <div className="flex flex-col items-center px-4 py-8 text-center">
    <div className="mb-4 w-32" aria-hidden="true">{art}</div>
    <h3 className="text-h3 font-bold">{title}</h3>
    <p className="mt-1 max-w-sm text-[0.9375rem] text-muted">{children}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

/**
 * The browser's own modal dialog, so focus stays inside and returns afterwards. Never render one inside something hidden: it would still block
 * the page while nobody can see it. `sheet` comes up from the bottom on phones and in from the right on tablets.
 */
export function Dialog({ title, onClose, children, kind = "box" }: { title: string; onClose: () => void; children: ReactNode; kind?: "box" | "sheet" }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    // The browser gives the focus back only when a dialog is closed, not when it is taken off the page.
    return () => { if (back?.isConnected) back.focus(); };
  }, []);
  const place = "max-md:mt-auto max-md:mb-0 max-md:w-full max-md:max-w-full max-md:rounded-b-none";
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}
      className={`m-auto max-h-[calc(100dvh-1.5rem)] animate-sheet overflow-y-auto overscroll-contain rounded-sheet bg-surface p-0 text-ink shadow-lift ${place} ${kind === "sheet" ? "md:mr-0 md:h-dvh md:max-h-dvh md:w-[26rem] md:rounded-r-none" : "md:w-[min(34rem,calc(100vw-2rem))]"}`}>
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-h2 font-bold">{title}</h2>
          <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="btn-icon -mr-2"><CloseIcon /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
