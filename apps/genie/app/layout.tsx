import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Twiggy Genie", description: "Order food by asking for it" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#17633a" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
