import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { BROWSER_COLOR, THEME_COOKIE, asTheme } from "@/lib/theme-shared";
import "./globals.css";

export const metadata: Metadata = { title: "Twiggy: find food you’ll love", description: "Discover restaurants near you, order in a few taps, or ask Genie for help" };

const theme = async () => asTheme((await cookies()).get(THEME_COOKIE)?.value);
export async function generateViewport(): Promise<Viewport> {
  const t = await theme();
  return {
    width: "device-width", initialScale: 1, viewportFit: "cover",
    themeColor: t === "system" ? [{ media: "(prefers-color-scheme: light)", color: BROWSER_COLOR.light }, { media: "(prefers-color-scheme: dark)", color: BROWSER_COLOR.dark }] : BROWSER_COLOR[t],
  };
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  const t = await theme();
  return <html lang="en" data-theme={t === "system" ? undefined : t}><body>{children}</body></html>;
}
