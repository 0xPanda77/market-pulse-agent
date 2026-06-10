import type { Metadata } from "next";
import Link from "next/link";
import { Martian_Mono, IBM_Plex_Mono } from "next/font/google";
import { PulseMark } from "@/components/pulse-mark";
import { SiteNav } from "@/components/site-nav";
import "./globals.css";

const martianMono = Martian_Mono({
  variable: "--font-martian-mono",
  subsets: ["latin"],
  weight: ["500", "700"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Market Pulse Agent",
  description: "A personal portfolio research agent built as an MCP server playground.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${martianMono.variable} ${plexMono.variable} antialiased`}
      >
        <div className="flex min-h-screen flex-col">
          <header className="sticky top-0 z-10 border-b border-border bg-bg/80 backdrop-blur supports-[backdrop-filter]:bg-bg/60">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-6 py-4">
              <Link href="/" className="flex items-center gap-3">
                <PulseMark className="h-5 w-14" />
                <span className="font-display text-sm font-bold tracking-[0.3em] text-text">
                  MARKET<span className="text-accent">_</span>PULSE
                </span>
              </Link>
              <SiteNav />
              <div className="hidden items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-text-muted sm:flex">
                <span className="status-dot" />
                Live feed
              </div>
            </div>
          </header>
          <main className="flex-1">{children}</main>
        </div>
      </body>
    </html>
  );
}
