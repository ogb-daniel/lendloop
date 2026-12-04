import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "LendLoop | Neighborhood Tool Lending Board",
  description:
    "Borrow what you need. Lend what you don't. A neighborhood tool-lending board backed by Clerk, Convex, and n8n automation.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body className="min-h-[100dvh] bg-[var(--surface-canvas)] text-[var(--ink-primary)] antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
