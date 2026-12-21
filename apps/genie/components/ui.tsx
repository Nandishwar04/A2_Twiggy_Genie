"use client";
import { useEffect, useRef, type ReactNode } from "react";

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-xl font-bold tracking-tight">
      <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
        <path d="M13 24V10" stroke="var(--color-leaf)" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M13 13C13 7 8 4 2.5 4 2.5 10 7 13 13 13Z" fill="var(--color-leaf)" />
        <path d="M13 18c0-5 4-8 10-8 0 5.500-4.500 8-10 8Z" fill="var(--color-marigold)" />
      </svg>
      Twiggy
    </span>
  );
}

const MARKS: Record<string, { color: string; label: string }> = {
  VEG: { color: "#17803d", label: "Vegetarian" }, JAIN: { color: "#17803d", label: "Jain" }, EGG: { color: "#c98a00", label: "Contains egg" },
  NONVEG: { color: "#9b2c1a", label: "Non-vegetarian" }, UNKNOWN: { color: "#6b7280", label: "Diet not stated" },
};
/** The square-and-dot mark printed on food packaging in India. */
export function DietMark({ diet }: { diet: string }) {
  const m = MARKS[diet] ?? MARKS.UNKNOWN!;
  return (
    <span role="img" aria-label={m.label} title={m.label} className="mt-0.5 inline-grid size-4 shrink-0 place-items-center rounded-[3px] border-[1.5px]" style={{ borderColor: m.color }}>
      {diet === "JAIN" ? <span className="text-[9px] leading-none font-bold" style={{ color: m.color }}>J</span>
        : diet === "UNKNOWN" ? <span className="text-[9px] leading-none font-bold" style={{ color: m.color }}>?</span>
        : <span className={`size-2 ${diet === "NONVEG" ? "[clip-path:polygon(50%_0,100%_100%,0_100%)]" : "rounded-full"}`} style={{ background: m.color }} />}
    </span>
  );
}

export const Notice = ({ tone = "bad", children }: { tone?: "bad" | "warn"; children: ReactNode }) => (
  <p role={tone === "bad" ? "alert" : undefined} className={`rounded-lg px-3 py-2 text-sm ${tone === "bad" ? "bg-chilli-wash text-chilli" : "bg-marigold-wash text-ink"}`}>{children}</p>
);

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} className="w-[min(30rem,calc(100vw-2rem))] rounded-xl bg-card p-0 text-ink shadow-xl">
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-xl font-bold">{title}</h2>
          <button type="button" onClick={() => ref.current?.close()} className="rounded-md px-2 py-1 text-sm font-semibold text-soft hover:bg-mint">Close</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
