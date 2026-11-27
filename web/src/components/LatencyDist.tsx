"use client";

import { useState } from "react";
import { useWidth } from "./useWidth";
import { fmtMs, percentile } from "@/lib/format";

export type LatencyRow = { id: string; stages: { reactive: number; destination: number } };

/**
 * Strip plot of full-loop latency (one dot per shock) with p50/p95 rules, plus
 * the per-hop breakdown as a table. Hovering a dot shows its hops.
 */
export function LatencyDist({ rows, unitNote }: { rows: LatencyRow[]; unitNote: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const full = rows.map((r) => r.stages.destination);
  const hop1 = rows.map((r) => r.stages.reactive);
  const hop2 = rows.map((r) => r.stages.destination - r.stages.reactive);
  if (!rows.length) return <div className="panel panel-body eyebrow">No data</div>;

  const w = Math.max(280, width);
  const m = { l: 16, r: 16, t: 28, b: 30 };
  const iw = w - m.l - m.r;
  const max = Math.ceil((Math.max(...full) * 1.08) / 500) * 500;
  const x = (v: number) => m.l + (v / max) * iw;
  const h = 132;
  // deterministic vertical jitter by rank to avoid overlap
  const sorted = full.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const lane = new Map<number, number>();
  sorted.forEach((d, k) => lane.set(d.i, (k % 5) - 2));
  const p50 = percentile(full, 50);
  const p95 = percentile(full, 95);
  const ticks = Array.from({ length: Math.floor(max / 500) + 1 }, (_, i) => i * 500);

  const stats = (xs: number[]) => ({ p50: percentile(xs, 50), p95: percentile(xs, 95), max: Math.max(...xs), min: Math.min(...xs) });
  const table = [
    { label: "Base receipt → Lasna react()", s: stats(hop1) },
    { label: "Lasna react() → Unichain callback", s: stats(hop2) },
    { label: "Full loop: Base → Unichain", s: stats(full), strong: true },
  ];

  return (
    <div>
      <div ref={ref} className="panel" style={{ padding: "8px 0 0", position: "relative" }}>
        <svg width={w} height={h} role="img" aria-label={`Full-loop latency, p50 ${Math.round(p50)} ms, p95 ${Math.round(p95)} ms, ${rows.length} loops`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={h - m.b} y2={h - m.b + (t % 1000 === 0 ? 7 : 4)} stroke="var(--rule-strong)" />
              {t % 1000 === 0 ? (
                <text x={x(t)} y={h - 8} fontSize={10.5} textAnchor="middle" fill="var(--ink-3)" className="num">
                  {t / 1000}s
                </text>
              ) : null}
            </g>
          ))}
          <line x1={m.l} x2={m.l + iw} y1={h - m.b} y2={h - m.b} stroke="var(--rule-strong)" />
          {[p50, p95].map((v, i) => (
            <line key={i} x1={x(v)} x2={x(v)} y1={m.t - 8} y2={h - m.b} stroke="var(--ink)" strokeWidth={1} />
          ))}
          {(() => {
            // one combined label, kept inside the plot whatever the width
            const label = `p50 ${fmtMs(p50)} ms · p95 ${fmtMs(p95)} ms`;
            const approx = label.length * 6.6;
            const lx = Math.min(Math.max(x(p50) - approx / 2, m.l), w - m.r - approx);
            return (
              <text x={lx} y={m.t - 12} fontSize={11} fill="var(--ink)" className="num">
                {label}
              </text>
            );
          })()}
          {full.map((v, i) => {
            const cy = (h - m.b + m.t) / 2 + (lane.get(i) ?? 0) * 11;
            return (
              <g key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
                <circle cx={x(v)} cy={cy} r={12} fill="transparent" />
                <circle cx={x(v)} cy={cy} r={hover === i ? 6 : 4.5} fill="var(--signal)" stroke="var(--paper)" strokeWidth={2} />
              </g>
            );
          })}
        </svg>
        {hover !== null ? (
          <div className="tip" style={{ left: Math.min(Math.max(x(full[hover]), 120), w - 120), top: 40 }}>
            <div>
              <b>{fmtMs(full[hover])} ms</b>
              <span className="k">full loop · shock {rows[hover].id}</span>
            </div>
            <div>
              {fmtMs(hop1[hover])} ms<span className="k">to Lasna</span>
            </div>
            <div>
              {fmtMs(hop2[hover])} ms<span className="k">Lasna to Unichain</span>
            </div>
          </div>
        ) : null}
      </div>
      <div className="table-wrap" style={{ marginTop: 16 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Hop</th>
              <th className="r">p50 ms</th>
              <th className="r">p95 ms</th>
              <th className="r">min ms</th>
              <th className="r">max ms</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.label}>
                <td style={{ fontWeight: r.strong ? 600 : 400 }}>{r.label}</td>
                <td className="r num">{fmtMs(r.s.p50)}</td>
                <td className="r num">{fmtMs(r.s.p95)}</td>
                <td className="r num">{fmtMs(r.s.min)}</td>
                <td className="r num">{fmtMs(r.s.max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note" style={{ marginTop: 10 }}>
        n = {rows.length}. {unitNote}
      </p>
    </div>
  );
}
