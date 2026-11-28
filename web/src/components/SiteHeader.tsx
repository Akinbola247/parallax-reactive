"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Wordmark } from "./Logo";

export const NAV = [
  { href: "/shock/", label: "Fire a shock" },
  { href: "/live/", label: "Live" },
  { href: "/loops/", label: "Loops" },
  { href: "/latency/", label: "Latency" },
  { href: "/mechanism/", label: "Mechanism" },
  { href: "/contracts/", label: "Contracts" },
  { href: "/docs/", label: "Docs" },
];
export const REPO = "https://github.com/Akinbola247/parallax-reactive";

export function SiteHeader() {
  const path = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const active = (href: string) => path === href || path === href.slice(0, -1) || path.startsWith(href);
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" style={{ textDecoration: "none" }} aria-label="Parallax home">
          <Wordmark />
        </Link>
        <nav className="site-nav" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <a className="chip hide-sm" href={REPO} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
            Source ↗
          </a>
          <button className="menu-btn" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen((o) => !o)}>
            <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden>
              <rect y="0" width="18" height="1.5" fill="currentColor" />
              <rect y="5.25" width="18" height="1.5" fill="currentColor" />
              <rect y="10.5" width="12" height="1.5" fill="currentColor" />
            </svg>
            <span className="sr-only">Menu</span>
          </button>
        </div>
      </div>
      {open ? (
        <nav id="mobile-nav" className="mobile-nav" aria-label="Main (mobile)">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} aria-current={active(n.href) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
          <a href={REPO} target="_blank" rel="noreferrer">
            Source ↗
          </a>
        </nav>
      ) : null}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <Wordmark />
          <p className="note" style={{ marginTop: 10 }}>
            Cross-chain LVR shield for Uniswap v4 LPs. Built for the Reactive Omni Buildathon, track Every Second Counts. MIT licensed.
          </p>
        </div>
        <nav aria-label="Footer" className="footer-links">
          <Link href="/">Overview</Link>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href}>
              {n.label}
            </Link>
          ))}
          <a href={REPO} target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
        </nav>
      </div>
    </footer>
  );
}
