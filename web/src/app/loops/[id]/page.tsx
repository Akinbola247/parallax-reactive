import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/PageHead";
import { LoopPlayer } from "@/components/LoopPlayer";
import { loopById, loops, RUN_LABEL } from "@/lib/loops";
import { EXPLORER, bpsBetween, fmtMs, fmtNum, priceAt, short } from "@/lib/format";

export const dynamicParams = false;
export function generateStaticParams() {
  return loops.map((l) => ({ id: String(l.id) }));
}
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Loop ${id}` };
}

export default async function LoopPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = loopById(Number(id));
  if (!l) notFound();
  const prev = loopById(l.id - 1);
  const next = loopById(l.id + 1);
  const rows: [string, string, string, string, string, string][] = [
    ["Base Sepolia", "origin swap", l.origin.hash, EXPLORER.base(l.origin.hash), String(l.origin.block), new Date(l.origin.timestampMs).toISOString().slice(11, 23)],
    ["Reactive Lasna", "react() → ReferenceForwarded", l.reactive.hash, EXPLORER.lasna(l.reactive.hash), String(l.reactive.block), new Date(l.reactive.timestamp * 1000).toISOString().slice(11, 19)],
    ["Unichain Sepolia", "callback → ReferenceUpdated", l.destination.hash, EXPLORER.uni(l.destination.hash), String(l.destination.block), new Date(l.destination.timestamp * 1000).toISOString().slice(11, 19)],
  ];
  const trades = [...l.arbs.map((a) => ({ ...a, pass: "race" })), ...l.postArbs.map((a) => ({ ...a, pass: "after callback" }))].filter((a) => a.status === "success");

  return (
    <>
      <PageHead index="02" kicker={`Loops / ${String(l.id).padStart(2, "0")}`} title={<>Loop {l.id}: <em>{fmtMs(l.chain.destination)} ms</em> Base → Unichain, on-chain</>}>
        <p>
          {RUN_LABEL[l.run]}. The reference moved {l.dir === "up" ? "up" : "down"} {fmtNum(Math.abs(bpsBetween(l.toTick, l.fromTick)), 0)} bp, from{" "}
          {fmtNum(priceAt(l.fromTick), 2)} to {fmtNum(priceAt(l.toTick), 2)} pUSD per pETH. The reactive contract forwarded it as sequence {l.reactive.seq ?? "—"}. The off-chain watcher saw the callback{" "}
          {fmtMs(l.observer.destination)} ms after it saw the Base receipt.
        </p>
      </PageHead>
      <div className="wrap page-body" style={{ display: "grid", gap: 28 }}>
        <LoopPlayer
          title="Observer clock · real time"
          loop={{
            origin: { t: 0, hash: l.origin.hash, block: l.origin.block },
            reactive: { t: l.observer.reactive, hash: l.reactive.hash, block: l.reactive.block },
            destination: { t: l.observer.destination, hash: l.destination.hash, block: l.destination.block },
            chain: l.chain,
          }}
        />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Stage</th>
                <th>Transaction</th>
                <th className="r">block</th>
                <th className="r">block time (UTC)</th>
                <th className="r">observer ms</th>
                <th className="r">chain ms</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([chain, what, hash, href, block, time], i) => (
                <tr key={chain}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{chain}</div>
                    <div className="num" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                      {what}
                    </div>
                  </td>
                  <td>
                    <a className="num" href={href} target="_blank" rel="noreferrer">
                      {short(hash, 10)} ↗
                    </a>
                  </td>
                  <td className="r num">{Number(block).toLocaleString("en-US")}</td>
                  <td className="r num">{time}</td>
                  <td className="r num">{i === 0 ? "0" : fmtMs(i === 1 ? l.observer.reactive : l.observer.destination)}</td>
                  <td className="r num">{i === 0 ? "0" : fmtMs(i === 1 ? l.chain.reactive : l.chain.destination)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">
          Observer ms: time after this benchmark process saw the Base receipt, polling every 100 ms over public RPC. Chain ms: block timestamp minus
          the Base block time. Base reports milliseconds; Lasna and Unichain report whole seconds, so chain values are quantised to about 1 s. The
          hook&apos;s own on-chain figure for this loop: <span className="num">{fmtMs(l.destination.onchainLoopMs)} ms</span>. The shock was sent{" "}
          {fmtMs(l.observer.submitToReceipt)} ms before its receipt was seen.
        </p>
        {trades.length ? (
          <div>
            <h3 style={{ marginBottom: 10 }}>Arbitrage on this loop</h3>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Pool</th>
                    <th>Pass</th>
                    <th className="r">gap</th>
                    <th className="r">fee paid</th>
                    <th className="r">arb profit pUSD</th>
                    <th>Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.map((a) => (
                    <tr key={a.hash}>
                      <td>
                        <span className="swatch" style={{ background: a.pool === "shielded" ? "var(--signal)" : "var(--steel)", marginRight: 8 }} />
                        {a.pool}
                      </td>
                      <td style={{ fontSize: 13 }}>{a.pass}</td>
                      <td className="r num">{a.gapTicks} t</td>
                      <td className="r num">{fmtNum((a.feePaidPips ?? 0) / 10_000, 3)}%</td>
                      <td className="r num">{fmtNum(a.pnlQuote, 2)}</td>
                      <td>
                        <a className="num" href={EXPLORER.uni(a.hash)} target="_blank" rel="noreferrer">
                          {short(a.hash)} ↗
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
        <nav className="pager" aria-label="Loop navigation">
          {prev ? (
            <Link className="btn" href={`/loops/${prev.id}/`}>
              ← Loop {prev.id}
            </Link>
          ) : (
            <span />
          )}
          <Link className="btn" href="/loops/">
            All loops
          </Link>
          {next ? (
            <Link className="btn" href={`/loops/${next.id}/`}>
              Loop {next.id} →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      </div>
    </>
  );
}
