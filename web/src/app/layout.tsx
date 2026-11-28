import type { Metadata, Viewport } from "next";
import { Inter_Tight, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { SiteHeader, SiteFooter } from "@/components/SiteHeader";

const grotesk = Inter_Tight({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-grotesk", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono-face", display: "swap" });

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
const site = process.env.NEXT_PUBLIC_SITE_URL || "https://akinbola247.github.io/parallax-reactive";

export const metadata: Metadata = {
  metadataBase: new URL(site.endsWith("/") ? site : site + "/"),
  title: { default: "Parallax: cross-chain LVR shield for Uniswap v4", template: "%s · Parallax" },
  description:
    "A Uniswap v4 hook on Unichain Sepolia that learns the Base Sepolia price through Reactive Network and charges stale-price arbitrage the difference, so LPs keep it.",
  openGraph: {
    title: "Parallax",
    description: "Cross-chain LVR shield for Uniswap v4 LPs. Base Sepolia → Reactive Lasna → Unichain Sepolia, measured in milliseconds.",
    images: [{ url: `${base}/og.png`, width: 1200, height: 630 }],
    type: "website",
  },
  twitter: { card: "summary_large_image", images: [`${base}/og.png`] },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2efe8" },
    { media: "(prefers-color-scheme: dark)", color: "#14130f" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${grotesk.variable} ${mono.variable}`}>
      <body>
        <a href="#main" className="sr-only">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
