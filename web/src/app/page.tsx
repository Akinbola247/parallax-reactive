import { Wordmark } from "@/components/Logo";
import { Ruler } from "@/components/Ruler";
import { Section } from "@/components/Section";
import { Instrument } from "@/components/Instrument";
import { LoopTrace, type LoopTraceItem } from "@/components/LoopTrace";
import { LatencyDist } from "@/components/LatencyDist";
import { ArbWindow, type ArbSummary } from "@/components/ArbWindow";
import { Mechanism } from "@/components/Mechanism";
import { FeeCurve } from "@/components/FeeCurve";
import { Contracts } from "@/components/Contracts";
import { benchArb, benchLatency, deployments, traces } from "@/lib/data";
import { EXPLORER, fmtMs, percentile, short } from "@/lib/format";

const REPO = "https://github.com/Akinbola247/parallax-reactive";

function buildTraces(): LoopTraceItem[] {
  return traces(benchLatency).map((t) => ({
    id: String(t.i),
    dir: t.dir,
    moveTicks: Math.abs(t.toTick - t.fromTick) || t.ticks,
    origin: { t: 0, hash: t.originHash, block: t.originBlock },
    reactive: { t: t.reactiveSeen, hash: t.reactiveHash, block: t.reactiveBlock },
    destination: { t: t.destSeen, hash: t.destHash, block: t.destBlock },
    clock: "observer",
  }));
}

function arbSummaries(): { pools: ArbSummary[]; arbLandP50?: number } {
  const pools: Record<"shielded" | "control", ArbSummary> = {
    shielded: { pool: "shielded", trades: 0, beforeCallback: 0, afterCallback: 0, arbProfit: 0, avgFeePips: 0, surged: 0 },
    control: { pool: "control", trades: 0, beforeCallback: 0, afterCallback: 0, arbProfit: 0, avgFeePips: 0, surged: 0 },
  };
  const land: number[] = [];
  for (const r of benchArb.rows) {
    if (r.error || !r.destination.block) continue;
    for (const [i, a] of [...(r.arbs ?? []), ...(r.postArbs ?? [])].entries()) {
      if (a.status !== "success") continue;
      const p = pools[a.pool];
      const before = a.block! < r.destination.block! || (a.block === r.destination.block && a.txIndex! < r.destination.txIndex!);
      p.trades++;
      if (before) p.beforeCallback++;
      else p.afterCallback++;
      p.arbProfit += a.pnlQuote ?? 0;
      p.avgFeePips += a.feePaidPips ?? 0;
      if ((a.feePaidPips ?? 0) > 500) p.surged++;
      if (i < (r.arbs?.length ?? 0) && a.timestamp && r.origin.timestampMs) land.push(a.timestamp * 1000 - r.origin.timestampMs + 500);
    }
  }
  for (const p of Object.values(pools)) p.avgFeePips = p.trades ? p.avgFeePips / p.trades : 0;
  return { pools: [pools.shielded, pools.control], arbLandP50: land.length ? percentile(land, 50) : undefined };
}

export default function Page() {
  const items = buildTraces();
  const full = items.map((i) => i.destination.t);
  const p50 = percentile(full, 50);
  const p95 = percentile(full, 95);
  const hop1 = percentile(items.map((i) => i.reactive.t), 50);
  const isFork = benchLatency.meta?.mode === "fork";
  const arbs = arbSummaries();
  const sampleTx = items.slice(0, 6);

  return (
    <>
      <header className="site-header">
        <div className="wrap">
          <a href="#top" style={{ textDecoration: "none" }} aria-label="Parallax home">
            <Wordmark />
          </a>
          <nav className="site-nav" aria-label="Sections">
            <a href="#instrument">Instrument</a>
            <a href="#loop">Loop trace</a>
            <a href="#latency">Latency</a>
            <a href="#window">Window</a>
            <a href="#mechanism">Mechanism</a>
            <a href="#contracts">Contracts</a>
          </nav>
          <a className="chip" href={REPO} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
            Source ↗
          </a>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="wrap">
            <div className="hero-grid">
              <div>
                <div className="eyebrow" style={{ marginBottom: 18 }}>
                  Reactive Omni Buildathon · track: Every Second Counts
                </div>
                <h1>
                  The price moved on Base. Your Unichain pool hasn&apos;t heard yet. <em>Parallax tells it.</em>
                </h1>
                <p className="hero-lede">
                  A cross-chain LVR shield for Uniswap v4 LPs. A reactive contract on Reactive Lasna watches the reference pool on Base Sepolia and
                  calls back into a Uniswap v4 hook on Unichain Sepolia. Until arbitrage has closed the gap, the hook charges it a surge fee that
                  matches the gap, so LPs keep the value.
                </p>
              </div>
              <div>
                <div className="readout-label">Full loop, p50 · Base swap → Unichain callback</div>
                <div className="big-figure">
                  {fmtMs(p50)}
                  <span style={{ fontSize: 22, letterSpacing: 0, marginLeft: 8, color: "var(--ink-3)" }}>ms</span>
                </div>
                <div className="num" style={{ marginTop: 10, color: "var(--ink-2)", fontSize: 13 }}>
                  p95 {fmtMs(p95)} ms · to Lasna p50 {fmtMs(hop1)} ms · n = {items.length}
                  {isFork ? " · local fork rehearsal" : " · measured on testnet"}
                </div>
                <div style={{ marginTop: 18 }}>
                  <Ruler ticks={Math.max(10, Math.ceil(p95 / 100))} major={10} height={16} accentAt={Math.round(p50 / 100)} />
                </div>
              </div>
            </div>
          </div>
        </section>

        <Section
          id="instrument"
          index="01"
          title="Shielded and control, side by side"
          lede={
            <p>
              Two Unichain pools with the same pair, the same liquidity and the same hook. The control pool has the shield switched off. Each
              vermilion tick on the time axis is a callback landing from Reactive. <b>Live</b> reads the chains directly from public RPC endpoints.{" "}
              <b>Replay</b> plays back the committed benchmark run.
            </p>
          }
        >
          <Instrument />
        </Section>

        <Section
          id="loop"
          index="02"
          title="Loop trace: event, Reactive, callback"
          lede={
            <p>
              Every shock is one full loop across three chains. Times are measured from the moment the observer saw the Base receipt, using one
              local clock and polling every {benchLatency.meta?.pollMs ?? 100} ms. The lane ticks show each chain&apos;s block cadence.
            </p>
          }
        >
          <LoopTrace items={items} />
        </Section>

        <Section
          id="latency"
          index="03"
          title="Latency distribution"
          lede={
            <p>
              One dot per loop. Full methodology, both clocks and the raw data are in{" "}
              <a href={`${REPO}/blob/main/LATENCY.md`} target="_blank" rel="noreferrer">
                LATENCY.md
              </a>
              .
            </p>
          }
        >
          <LatencyDist
            rows={items.map((i) => ({ id: i.id, stages: { reactive: i.reactive.t, destination: i.destination.t } }))}
            unitNote="Observer clock: the time between the observer seeing the Base receipt and seeing each log, from one process on one machine. On-chain timestamps (Base in ms, Lasna and Unichain in whole seconds) are reported alongside in LATENCY.md."
          />
        </Section>

        <Section
          id="window"
          index="04"
          title="The window that is left"
          lede={
            <p className="callout">
              The shield works only after the callback lands. An arbitrageur who sees the Base swap and gets a Unichain transaction into a block
              before the callback still trades at the old reference and pays only the base fee. Every second Reactive removes from the loop
              shrinks this window. That is why the loop has to run on Reactive Omni, and why we measure it.
            </p>
          }
        >
          <ArbWindow loopP50={p50} loopP95={p95} arbLandP50={arbs.arbLandP50} pools={arbs.pools} />
          <p className="note" style={{ marginTop: 10 }}>
            Arbitrage figures come from the bundled arb-bot run ({benchArb.rows.length} shocks
            {benchArb.meta?.reactionMs ? `, reaction delay ${benchArb.meta.reactionMs} ms` : ""}). The bot only trades the profitable part of the
            gap, given the fee the hook quotes at that moment. Arbitrageur profit is measured at the reference price and equals the LPs&apos; loss
            against rebalancing (LVR) on those trades.
          </p>
        </Section>

        <Section id="mechanism" index="05" title="Mechanism">
          <Mechanism />
          <div style={{ marginTop: 44 }} className="grid-2">
            <div>
              <h3 style={{ marginBottom: 10 }}>Fee curve</h3>
              <p>
                Only swaps that move the pool <i>toward</i> the reference pay the surge: that is the arbitrage leg, the trade that takes
                stale-price value from LPs. Swaps in the other direction pay the base fee. The surge decays with a half-life measured by timestamp,
                so the pool converges anyway, and arbitrageurs bid down a falling fee, which works like a Dutch auction for the right to rebalance.
              </p>
            </div>
            <div className="panel panel-body">
              <FeeCurve />
            </div>
          </div>
        </Section>

        <Section id="contracts" index="06" title="Contracts and full-loop transactions">
          <Contracts />
          <h3 style={{ margin: "32px 0 12px" }}>Sample loops</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Base Sepolia: origin swap</th>
                  <th>Lasna: react()</th>
                  <th>Unichain: callback</th>
                  <th className="r">full loop ms</th>
                </tr>
              </thead>
              <tbody>
                {sampleTx.map((t) => (
                  <tr key={t.id}>
                    <td className="num">{t.id}</td>
                    <td>
                      <a className="num" href={EXPLORER.base(t.origin.hash!)} target="_blank" rel="noreferrer">
                        {short(t.origin.hash)}
                      </a>
                    </td>
                    <td>
                      <a className="num" href={EXPLORER.lasna(t.reactive.hash!)} target="_blank" rel="noreferrer">
                        {short(t.reactive.hash)}
                      </a>
                    </td>
                    <td>
                      <a className="num" href={EXPLORER.uni(t.destination.hash!)} target="_blank" rel="noreferrer">
                        {short(t.destination.hash)}
                      </a>
                    </td>
                    <td className="r num">{fmtMs(t.destination.t)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!deployments.deployed ? <p className="note">Testnet deployment pending. The rows above come from the local fork rehearsal.</p> : null}
        </Section>
      </main>

      <footer className="site-footer">
        <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: 16, justifyContent: "space-between" }}>
          <span>Parallax · built for the Reactive Omni Buildathon · MIT</span>
          <span>
            <a href={REPO} target="_blank" rel="noreferrer">
              github.com/Akinbola247/parallax-reactive
            </a>
          </span>
        </div>
      </footer>
    </>
  );
}
