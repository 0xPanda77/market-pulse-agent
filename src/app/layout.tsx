import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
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
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <nav className="flex gap-4 border-b border-gray-200 px-6 py-3 text-sm font-medium">
          <Link href="/" className="hover:underline">Dashboard</Link>
          <Link href="/research" className="hover:underline">Research</Link>
          <Link href="/portfolio" className="hover:underline">Portfolio</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
