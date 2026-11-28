import Link from "next/link";
import { Ruler } from "@/components/Ruler";
import { Mechanism } from "@/components/Mechanism";
import { arbOutcome, latencyStats, loops } from "@/lib/loops";
import { fmtMs, fmtNum } from "@/lib/format";

export default function Landing() {
  const s = latencyStats(loops.filter((l) => l.run === "latency"));
  const fast = arbOutcome("arb");
  const slow = arbOutcome("arbSlow");
  const hasArb = fast.control.trades + slow.control.trades > 0;
  const signed = (x: number) => `${x >= 0 ? "+" : "−"}${fmtNum(Math.abs(x), 0)}`;

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="hero-grid">
            <div>
              <div className="eyebrow" style={{ marginBottom: 18 }}>
                Cross-chain LVR shield · Uniswap v4 · Reactive Network
              </div>
              <h1>
                The price moved on Base. Your Unichain pool hasn&apos;t heard yet. <em>Parallax tells it.</em>
              </h1>
              <p className="hero-lede">
                When a price moves on one chain, the same pair on another chain is stale for seconds. The first arbitrageur takes the gap from
                LPs. Parallax carries the move from Base Sepolia through a reactive contract on Reactive Lasna into a Uniswap v4 hook on Unichain
                Sepolia. From then on, the hook charges the arbitrage leg a fee about as large as the gap.
              </p>
              <div className="cta-row">
                <Link className="btn primary" href="/shock/">
                  Fire a price shock →
                </Link>
                <Link className="btn" href="/live/">
                  Live monitor
                </Link>
                <Link className="btn" href="/loops/">
                  Inspect {loops.length} loops
                </Link>
                <Link className="btn" href="/docs/">
                  Run it yourself
                </Link>
              </div>
            </div>
            <div>
              <div className="readout-label">Full loop on-chain, p50 · Base block → Unichain callback block</div>
              <div className="big-figure">
                {fmtMs(s.chainFull.p50)}
                <span style={{ fontSize: 22, letterSpacing: 0, marginLeft: 8, color: "var(--ink-3)" }}>ms</span>
              </div>
              <div className="num" style={{ marginTop: 10, color: "var(--ink-2)", fontSize: 13, lineHeight: 1.7 }}>
                p95 {fmtMs(s.chainFull.p95)} ms on block timestamps · n = {s.chainFull.n} testnet shocks
                <br />
                seen by an off-chain watcher over public RPC: p50 {fmtMs(s.observerFull.p50)} ms
              </div>
              <div style={{ marginTop: 18 }}>
                <Ruler ticks={Math.max(10, Math.ceil((s.chainFull.p95 + 500) / 100))} major={10} height={16} accentAt={Math.round(s.chainFull.p50 / 100)} />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="readouts">
            <div>
              <div className="readout-label">Loops closed on testnet</div>
              <div className="readout-value">{loops.length}</div>
            </div>
            <div>
              <div className="readout-label">Base → Lasna react(), observed p50</div>
              <div className="readout-value">
                {fmtMs(s.observerToReactive.p50)}
                <span className="readout-unit">ms</span>
              </div>
            </div>
            <div>
              <div className="readout-label">LP P&amp;L vs reference · control pool</div>
              <div className="readout-value" style={{ color: "var(--steel)" }}>
                {hasArb ? signed(-(fast.control.profit + slow.control.profit)) : "—"}
                <span className="readout-unit">pUSD</span>
              </div>
            </div>
            <div>
              <div className="readout-label">LP P&amp;L vs reference · shielded pool</div>
              <div className="readout-value" style={{ color: "var(--signal-ink)" }}>
                {hasArb ? signed(-(fast.shielded.profit + slow.shielded.profit)) : "—"}
                <span className="readout-unit">pUSD</span>
              </div>
            </div>
          </div>
          <p className="note" style={{ marginTop: 10 }}>
            Same shocks, same arbitrage bot, same liquidity: {fast.control.trades + slow.control.trades} arbitrage trades on each pool over the two
            arbitrage runs. P&amp;L is valued at the Base reference price, so a loss here is LVR paid to the arbitrageur. See{" "}
            <Link href="/latency/">Latency</Link> for the method and both runs.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="section-head">
            <div className="section-index">
              <b>01</b> / PROBLEM
            </div>
            <div>
              <h2>Stale quotes are paid for by LPs</h2>
              <p style={{ marginTop: 12 }}>
                Base Sepolia produces a block every 200 ms. Unichain Sepolia produces one every second. When pETH reprices on Base, the
                Unichain pool keeps quoting the old price until someone trades against it. That someone buys at the stale price and sells at the
                new one. The difference is <b>loss-versus-rebalancing</b>, and LPs pay it on every move. A pool cannot defend itself, because it
                does not know the price on the other chain.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="section-head">
            <div className="section-index">
              <b>02</b> / LOOP
            </div>
            <div>
              <h2>Event → Reactive → callback</h2>
              <p style={{ marginTop: 12 }}>
                Every loop starts from a Swap event, runs through a reactive contract and ends in a callback. No keeper and no off-chain relayer
                are involved. <Link href="/mechanism/">Read the mechanism →</Link>
              </p>
            </div>
          </div>
          <Mechanism />
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="cards-3">
            {[
              { href: "/live/", k: "Live", t: "Shielded vs control", d: "Both Unichain pools against the Base reference, with the fee the hook charges right now." },
              { href: "/loops/", k: "Loops", t: "Every shock, traced", d: "Three transactions per loop on three explorers, with milliseconds for each hop." },
              { href: "/contracts/", k: "Contracts", t: "Two diamonds", d: "The hook diamond (Unichain) and the reactive diamond (Lasna): addresses and facets." },
            ].map((c) => (
              <Link key={c.href} className="link-card" href={c.href}>
                <div className="eyebrow">{c.k}</div>
                <h3 style={{ margin: "8px 0 6px" }}>{c.t}</h3>
                <p style={{ fontSize: 14 }}>{c.d}</p>
                <span className="arrow">→</span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
