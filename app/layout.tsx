import type { Metadata, Viewport } from "next";
import { Mukta } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const mukta = Mukta({ subsets: ["devanagari", "latin"], weight: ["400", "600", "800"], display: "swap" });

export const metadata: Metadata = {
  title: "Lettera",
  description: "That paper you keep ignoring? Lettera explains it, writes the reply and reminds you.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#c9dfee" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="hi"><body className={mukta.className}>{children}</body></html>;
}
