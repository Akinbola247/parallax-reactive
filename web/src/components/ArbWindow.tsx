"use client";

import { useWidth } from "./useWidth";
import { fmtMs, fmtNum } from "@/lib/format";

export type ArbSummary = {
  pool: "shielded" | "control";
  trades: number;
  beforeCallback: number;
  afterCallback: number;
  arbProfit: number; // pUSD, = LP loss against the reference
  avgFeePips: number;
  surged: number;
};

/**
 * The honest part: between the Base swap and the callback there is a window in
 * which an arbitrageur trades the shielded pool at the old reference.
 */
export function ArbWindow({ loopP50, loopP95, arbLandP50, pools }: { loopP50: number; loopP95: number; arbLandP50?: number; pools: ArbSummary[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = Math.max(280, width);
  const span = Math.ceil((Math.max(loopP95, arbLandP50 ?? 0) + 1500) / 1000) * 1000;
  const h = 120;
  const m = { l: 12, r: 14 };
  const iw = w - m.l - m.r;
  const x = (t: number) => m.l + (t / span) * iw;
  const secs = Array.from({ length: span / 1000 + 1 }, (_, i) => i * 1000);
  const base = Array.from({ length: span / 200 + 1 }, (_, i) => i * 200);
  const open0 = 0;
  return (
    <div>
      <div ref={ref} className="panel" style={{ padding: "10px 0 0" }}>
        <svg width={w} height={h} role="img" aria-label={`Arbitrage window: open from the Base swap until the callback lands at about ${Math.round(loopP50)} ms`}>
          <rect x={x(open0)} y={22} width={Math.max(0, x(loopP50) - x(open0))} height={48} fill="var(--signal-wash)" />
          <rect x={x(loopP50)} y={22} width={Math.max(0, x(span) - x(loopP50))} height={48} fill="var(--paper-3)" />
          <text x={x(open0) + 6} y={38} fontSize={11} fill="var(--ink)">
            {w < 640 ? "base fee" : "window: arbitrage pays the base fee"}
          </text>
          <text x={x(loopP50) + 6} y={38} fontSize={11} fill="var(--ink)">
            {w < 640 ? "surge" : "shielded: arbitrage pays the surge"}
          </text>
          <line x1={x(loopP50)} x2={x(loopP50)} y1={16} y2={76} stroke="var(--signal)" strokeWidth={2} />
          <text x={x(loopP50) + 6} y={62} fontSize={11} fill="var(--ink-2)" className="num">
            callback p50 {fmtMs(loopP50)} ms
          </text>
          {arbLandP50 !== undefined ? (
            <g>
              <circle cx={x(arbLandP50)} cy={46} r={4.5} fill="var(--ink)" stroke="var(--paper)" strokeWidth={2} />
              <text
                x={x(arbLandP50) > w - 150 ? x(arbLandP50) - 9 : x(arbLandP50) + 9}
                textAnchor={x(arbLandP50) > w - 150 ? "end" : "start"}
                y={50}
                fontSize={11}
                fill="var(--ink-2)"
                className="num"
              >
                bot&apos;s arb lands p50 {fmtMs(arbLandP50)} ms
              </text>
            </g>
          ) : null}
          {base.map((t) => (
            <line key={t} x1={x(t)} x2={x(t)} y1={84} y2={t % 1000 === 0 ? 94 : 89} stroke="var(--rule-strong)" />
          ))}
          {secs.map((t) => (
            <text key={t} x={x(t)} y={110} fontSize={10.5} textAnchor="middle" fill="var(--ink-3)" className="num">
              {t / 1000}s
            </text>
          ))}
        </svg>
      </div>
      {pools.some((p) => p.trades) ? (
        <div className="table-wrap" style={{ marginTop: 16 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Pool</th>
                <th className="r">arb trades</th>
                <th className="r">before callback</th>
                <th className="r">after callback</th>
                <th className="r">avg fee paid</th>
                <th className="r">arbitrageur profit (pUSD)</th>
              </tr>
            </thead>
            <tbody>
              {pools.map((p) => (
                <tr key={p.pool}>
                  <td>
                    <span className="swatch" style={{ background: p.pool === "shielded" ? "var(--signal)" : "var(--steel)", marginRight: 8 }} />
                    {p.pool === "shielded" ? "Shielded" : "Control"}
                  </td>
                  <td className="r num">{p.trades}</td>
                  <td className="r num">{p.beforeCallback}</td>
                  <td className="r num">{p.afterCallback}</td>
                  <td className="r num">{fmtNum(p.avgFeePips / 10_000, 3)}%</td>
                  <td className="r num">{fmtNum(p.arbProfit, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
