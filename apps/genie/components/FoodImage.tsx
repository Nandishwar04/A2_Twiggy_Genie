"use client";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { photoOf, shapeOf, splitDish, type Shape } from "@/lib/food";

const INK = "var(--color-on-accent)"; const [M, P, L, W] = ["var(--color-mango)", "var(--color-papaya)", "var(--color-lime)", "var(--color-plate)"];
const line = { fill: "none", stroke: INK, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const plate = <ellipse cx="60" cy="72" rx="46" ry="20" fill={W} stroke={INK} strokeWidth="3" />;
const bowl = (top: ReactNode) => <>{top}<path d="M16 58h88c0 24-18 38-44 38S16 82 16 58Z" fill={W} stroke={INK} strokeWidth="3" strokeLinejoin="round" /></>;
/** One drawing for each kind of food. They show no particular ingredient, because nothing here knows what is in a dish. */
const ART: Record<Shape, ReactNode> = {
  curry: bowl(<><ellipse cx="60" cy="57" rx="44" ry="13" fill={P} stroke={INK} strokeWidth="3" /><path d="M44 57c8-6 22 6 32-2" {...line} stroke={W} /></>),
  rice: bowl(<><path d="M20 58c2-24 20-34 40-34s38 10 40 34Z" fill={M} stroke={INK} strokeWidth="3" /><path d="m44 42 6-3m10 10 7-2m8-10 5 4m-34 10 6 2" {...line} /></>),
  noodles: bowl(<><path d="M22 58c0-20 14-30 38-30s38 10 38 30Z" fill={M} stroke={INK} strokeWidth="3" /><path d="M34 56c0-14 16-14 16 0m2 0c0-18 20-18 20 0m2 0c0-12 14-12 14 0M78 32 98 8M86 34l20-20" {...line} /></>),
  dosa: <>{plate}<path d="M18 60 92 34c8-2 12 8 4 13L36 78c-14 5-26-10-18-18Z" fill={M} stroke={INK} strokeWidth="3" strokeLinejoin="round" /><path d="m40 62 8 6m8-13 8 6m9-13 7 6" {...line} /></>,
  bun: <>{plate}<path d="M28 54c0-20 14-30 32-30s32 10 32 30Z" fill={M} stroke={INK} strokeWidth="3" /><path d="M24 55c8 8 12-2 20 4s12-4 20 1 14-5 32-5" {...line} stroke={P} strokeWidth="7" /><path d="M28 64h64c0 10-6 14-12 14H40c-6 0-12-4-12-14Z" fill={M} stroke={INK} strokeWidth="3" /><path d="m50 36 3 3m12-6 3 3" {...line} /></>,
  sweet: <>{plate}<circle cx="42" cy="58" r="16" fill={P} stroke={INK} strokeWidth="3" /><circle cx="76" cy="58" r="16" fill={P} stroke={INK} strokeWidth="3" /><circle cx="59" cy="42" r="16" fill={M} stroke={INK} strokeWidth="3" /><path d="M53 37c2-3 5-4 8-4" {...line} stroke={W} /></>,
  drink: <><path d="M36 34h48l-6 60H42Z" fill={W} stroke={INK} strokeWidth="3" strokeLinejoin="round" /><path d="M38.500 52h43L78 92H42.500Z" fill={P} /><path d="M36 34h48l-6 60H42ZM66 34 76 8h12" {...line} /></>,
  salad: bowl(<><path d="M22 58c0-14 10-22 20-18 4-16 24-16 30-2 14-4 26 6 26 20Z" fill={L} stroke={INK} strokeWidth="3" /><circle cx="52" cy="48" r="6" fill={P} stroke={INK} strokeWidth="3" /><circle cx="78" cy="50" r="5" fill={M} stroke={INK} strokeWidth="3" /></>),
  bites: <>{plate}<circle cx="38" cy="58" r="14" fill={M} stroke={INK} strokeWidth="3" /><circle cx="66" cy="64" r="14" fill={M} stroke={INK} strokeWidth="3" /><circle cx="58" cy="42" r="14" fill={M} stroke={INK} strokeWidth="3" /><circle cx="90" cy="58" r="9" fill={L} stroke={INK} strokeWidth="3" /></>,
  thali: <><circle cx="60" cy="60" r="44" fill={W} stroke={INK} strokeWidth="3" /><circle cx="44" cy="44" r="12" fill={P} stroke={INK} strokeWidth="3" /><circle cx="76" cy="44" r="12" fill={L} stroke={INK} strokeWidth="3" /><path d="M34 70h52c-2 14-12 22-26 22s-24-8-26-22Z" fill={M} stroke={INK} strokeWidth="3" strokeLinejoin="round" /></>,
};
export const FoodArt = ({ shape }: { shape: Shape }) => <svg viewBox="0 0 120 120" aria-hidden="true" className="h-full w-full">{ART[shape]}</svg>;

const GROUNDS = ["bg-ground-1", "bg-ground-2", "bg-ground-3", "bg-ground-4"];
/**
 * A dish's photograph, or a drawing when there is none or it cannot be loaded. The box has its size before anything loads, so nothing jumps.
 * `className` must give it a size or an aspect ratio.
 */
export function FoodImage({ name, className, sizes, eager = false, quiet = false }: { name: string; className: string; sizes: string; eager?: boolean; /** Beside text that already says what it is. */ quiet?: boolean }) {
  const [broken, setBroken] = useState(false);
  const src = photoOf(name);
  const { base } = splitDish(name);
  const ground = GROUNDS[[...base].reduce((n, c) => n + c.charCodeAt(0), 0) % GROUNDS.length];
  return (
    <span className={`relative block shrink-0 overflow-hidden ${ground} ${className}`} data-food-image={src && !broken ? "photo" : "drawing"}>
      {src && !broken
        ? <Image src={src} alt={quiet ? "" : `Representative photo of ${base}`} fill sizes={sizes} loading={eager ? "eager" : "lazy"} onError={() => setBroken(true)} className="object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
        : <span className="absolute inset-[12%]"><FoodArt shape={shapeOf(base)} /></span>}
    </span>
  );
}
