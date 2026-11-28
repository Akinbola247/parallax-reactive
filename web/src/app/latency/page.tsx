import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/PageHead";
import { LatencyDist } from "@/components/LatencyDist";
import { ArbWindow, type ArbSummary } from "@/components/ArbWindow";
import { arbOutcome, latencyStats, loops, benches, type Stats } from "@/lib/loops";
import { fmtMs, percentile } from "@/lib/format";

export const metadata: Metadata = { title: "Latency" };
const REPO = "https://github.com/Akinbola247/parallax-reactive";

function Row({ label, s, strong }: { label: string; s: Stats; strong?: boolean }) {
  return (
    <tr>
      <td style={{ fontWeight: strong ? 600 : 400 }}>{label}</td>
      <td className="r num">{s.n}</td>
      <td className="r num">{fmtMs(s.p50)}</td>
      <td className="r num">{fmtMs(s.p95)}</td>
      <td className="r num">{fmtMs(s.min)}</td>
      <td className="r num">{fmtMs(s.max)}</td>
    </tr>
  );
}

function summaries(run: "arb" | "arbSlow"): ArbSummary[] {
  const o = arbOutcome(run);
  return (["shielded", "control"] as const).map((p) => ({
    pool: p,
    trades: o[p].trades,
    beforeCallback: o[p].before,
    afterCallback: o[p].after,
    arbProfit: o[p].profit,
    avgFeePips: o[p].trades ? o[p].feeSum / o[p].trades : 0,
    surged: o[p].surged,
  }));
}

export default function LatencyPage() {
  const lat = loops.filter((l) => l.run === "latency");
  const s = latencyStats(lat);
  // when the fast arbitrageur's first trade landed, relative to the Base block (chain clock)
  const land = loops
    .filter((l) => l.run === "arb")
    .flatMap((l) => l.arbs.filter((a) => a.status === "success" && a.timestamp).map((a) => a.timestamp! * 1000 - l.origin.timestampMs));
  return (
    <>
      <PageHead index="03" kicker="Latency" title={<>How long a pool <em>stays stale</em></>}>
        <p>
          {s.chainFull.n} shocks on testnet. On block timestamps, a swap on Base Sepolia reaches the Parallax hook on Unichain Sepolia in{" "}
          <b>p50 {fmtMs(s.chainFull.p50)} ms</b> (p95 {fmtMs(s.chainFull.p95)} ms). An off-chain watcher polling public RPC endpoints sees the
          callback p50 {fmtMs(s.observerFull.p50)} ms after it sees the Base receipt.
        </p>
      </PageHead>
      <div className="wrap page-body" style={{ display: "grid", gap: 36 }}>
        <div>
          <h3 style={{ marginBottom: 12 }}>Observer clock, one dot per loop</h3>
          <LatencyDist
            rows={lat.map((l) => ({ id: String(l.id), stages: { reactive: l.observer.reactive, destination: l.observer.destination } }))}
            unitNote="Observer clock: the time between this process seeing the Base receipt and seeing each log, from one machine polling every 100 ms."
          />
        </div>
        <div>
          <h3 style={{ marginBottom: 12 }}>Both clocks</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Span</th>
                  <th className="r">n</th>
                  <th className="r">p50 ms</th>
                  <th className="r">p95 ms</th>
                  <th className="r">min ms</th>
                  <th className="r">max ms</th>
                </tr>
              </thead>
              <tbody>
                <Row label="Chain: Base block time → Unichain callback block time" s={s.chainFull} strong />
                <Row label="Observer: Base receipt seen → Unichain callback seen" s={s.observerFull} strong />
                <Row label="Observer: Base receipt seen → Lasna react() seen" s={s.observerToReactive} />
                <Row label="Observer: Lasna react() seen → Unichain callback seen" s={s.observerHop2} />
                <Row label="Observer: shock sent → Base receipt seen" s={s.submitToReceipt} />
              </tbody>
            </table>
          </div>
        </div>
        <div className="prose">
          <h2>Method</h2>
          <ol>
            <li>
              <code className="inline">npm run bench</code> sends a swap on the Base Sepolia reference pool that moves the price 80 to 300 ticks,
              alternating direction. Every shock is above the reactive contract&apos;s 10-tick threshold, so every shock should close a loop.
            </li>
            <li>
              The script polls all three chains every 100 ms. It looks for the shock receipt on Base, then for the{" "}
              <code className="inline">ReferenceForwarded</code> log on the Lasna reactive diamond and the{" "}
              <code className="inline">ReferenceUpdated</code> log on the Unichain hook, both filtered by the indexed origin transaction hash.
            </li>
            <li>
              The <b>chain clock</b> subtracts the Base block <code className="inline">timestampMs</code> from the Unichain block timestamp. Anyone
              can reproduce it from the explorers. Unichain timestamps are whole seconds, so each value carries up to about 1 s of quantisation.
            </li>
            <li>
              The <b>observer clock</b> takes every reading in one process on one machine, so skew between chains cannot distort it. It includes the
              time public RPC nodes take to serve a new block and its logs, which is why it is higher than the chain clock.
            </li>
            <li>
              Lasna block timestamps run slightly behind Base&apos;s clock, so a Lasna-only chain-clock split is not meaningful and is not quoted.
              Per-hop figures use the observer clock.
            </li>
          </ol>
          <p>
            Raw data and the generated report: <a href={`${REPO}/blob/main/LATENCY.md`}>LATENCY.md</a> and{" "}
            <a href={`${REPO}/tree/main/data`}>data/</a>. Every loop is listed in the <Link href="/loops/">loop explorer</Link>.
          </p>
        </div>
        <div>
          <h2 style={{ marginBottom: 12 }}>The window that is left</h2>
          <p className="callout" style={{ marginBottom: 18 }}>
            The shield works only after the callback lands. An arbitrageur who reaches a Unichain block first still trades at the old reference
            and pays the base fee. Every second Reactive takes off the loop shrinks this window. Below: the same bot racing both pools, once
            reacting immediately and once 3 s after the Base receipt.
          </p>
          {benches.arb.rows.length ? (
            <>
              <h3 style={{ margin: "8px 0 10px" }}>Bot reacts immediately</h3>
              <ArbWindow loopP50={s.chainFull.p50} loopP95={s.chainFull.p95} arbLandP50={land.length ? percentile(land, 50) : undefined} pools={summaries("arb")} />
            </>
          ) : null}
          {benches.arbSlow.rows.length ? (
            <>
              <h3 style={{ margin: "28px 0 10px" }}>Bot reacts 3 s after the Base receipt</h3>
              <ArbWindow loopP50={s.chainFull.p50} loopP95={s.chainFull.p95} pools={summaries("arbSlow")} />
            </>
          ) : null}
          <p className="note" style={{ marginTop: 10 }}>
            Arbitrageur profit is valued at the Base reference price and equals the LPs&apos; loss against rebalancing on those trades. The bot
            previews the hook&apos;s fee and trades only the profitable part of the gap. A second pass after the callback takes whatever is still
            profitable.
          </p>
        </div>
      </div>
    </>
  );
}
