"use client";

import { useMemo, useRef, useState } from "react";
import { useWidth } from "./useWidth";
import { priceAt, fmtNum, bpsBetween } from "@/lib/format";

export type Pt = { t: number; tick: number };
type SeriesKey = "reference" | "shielded" | "control";

const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: "reference", label: "Reference · Base Sepolia", color: "var(--ink)" },
  { key: "shielded", label: "Shielded pool · Unichain", color: "var(--signal)" },
  { key: "control", label: "Control pool · Unichain", color: "var(--steel)" },
];

/** value of a stepped series at time t (last point at or before t) */
function at(xs: Pt[], t: number): number | undefined {
  let v: number | undefined;
  for (const p of xs) {
    if (p.t <= t) v = p.tick;
    else break;
  }
  return v;
}

function niceTicks(min: number, max: number, count = 5) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? mag * 10;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v);
  return out;
}

export function DivergenceChart({
  series,
  arrivals = [],
  height = 300,
  timeLabel = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour12: false }),
}: {
  series: Record<SeriesKey, Pt[]>;
  arrivals?: { t: number; label: string }[];
  height?: number;
  timeLabel?: (t: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const m = { top: 12, right: 64, bottom: 28, left: 56 };
  const w = Math.max(280, width);
  const iw = w - m.left - m.right;
  const ih = height - m.top - m.bottom;

  const sorted = useMemo(() => {
    const s = {} as Record<SeriesKey, Pt[]>;
    for (const k of Object.keys(series) as SeriesKey[]) s[k] = [...series[k]].sort((a, b) => a.t - b.t);
    return s;
  }, [series]);

  const all = [...sorted.reference, ...sorted.shielded, ...sorted.control];
  if (!all.length) {
    return (
      <div ref={ref} className="panel" style={{ height, display: "grid", placeItems: "center" }}>
        <span className="eyebrow">No swaps in the window yet</span>
      </div>
    );
  }
  const t0 = Math.min(...all.map((p) => p.t));
  const t1 = Math.max(...all.map((p) => p.t), ...arrivals.map((a) => a.t)) + 1000;
  const prices = all.map((p) => priceAt(p.tick));
  const pMin = Math.min(...prices);
  const pMax = Math.max(...prices);
  const pad = (pMax - pMin) * 0.12 || pMin * 0.002;
  const y0 = pMin - pad;
  const y1 = pMax + pad;
  const x = (t: number) => m.left + ((t - t0) / (t1 - t0)) * iw;
  const y = (p: number) => m.top + (1 - (p - y0) / (y1 - y0)) * ih;

  const path = (xs: Pt[]) => {
    if (!xs.length) return "";
    let d = `M${x(xs[0].t)},${y(priceAt(xs[0].tick))}`;
    for (let i = 1; i < xs.length; i++) {
      d += `H${x(xs[i].t)}V${y(priceAt(xs[i].tick))}`;
    }
    d += `H${x(t1)}`;
    return d;
  };

  const yt = niceTicks(y0, y1, 4);
  const xt = niceTicks(t0, t1, Math.max(2, Math.floor(iw / 120)));
  const hoverT = hover === null ? null : t0 + ((hover - m.left) / iw) * (t1 - t0);

  function onMove(e: React.PointerEvent) {
    const r = svgRef.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    setHover(px < m.left || px > m.left + iw ? null : px);
  }

  const lastOf = (k: SeriesKey) => sorted[k][sorted[k].length - 1];

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <div className="legend" style={{ marginBottom: 10 }}>
        {SERIES.map((s) => (
          <span key={s.key}>
            <span className="key" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span>
          <span className="key" style={{ background: "var(--signal)", width: 2, height: 10 }} />
          Callback lands
        </span>
      </div>
      <svg
        ref={svgRef}
        width={w}
        height={height}
        role="img"
        aria-label="Reference price on Base Sepolia against the shielded and control pools on Unichain Sepolia"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        style={{ display: "block", touchAction: "pan-y" }}
      >
        {yt.map((v) => (
          <g key={v}>
            <line x1={m.left} x2={m.left + iw} y1={y(v)} y2={y(v)} stroke="var(--rule)" />
            <text x={m.left - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--ink-3)" className="num">
              {fmtNum(v, v >= 1000 ? 0 : 2)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={m.top + ih} y2={m.top + ih + 5} stroke="var(--rule-strong)" />
            <text x={x(t)} y={m.top + ih + 18} textAnchor="middle" fontSize={11} fill="var(--ink-3)" className="num">
              {timeLabel(t)}
            </text>
          </g>
        ))}
        <line x1={m.left} x2={m.left + iw} y1={m.top + ih} y2={m.top + ih} stroke="var(--rule-strong)" />
        {arrivals.map((a, i) => (
          <line key={i} x1={x(a.t)} x2={x(a.t)} y1={m.top + ih - 10} y2={m.top + ih} stroke="var(--signal)" strokeWidth={2} />
        ))}
        {SERIES.map((s) => (
          <path key={s.key} d={path(sorted[s.key])} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {SERIES.map((s) => {
          const l = lastOf(s.key);
          if (!l) return null;
          return <circle key={s.key} cx={x(t1)} cy={y(priceAt(l.tick))} r={4} fill={s.color} stroke="var(--paper)" strokeWidth={2} />;
        })}
        {(() => {
          // end labels only where they do not collide; the legend and tooltip carry the rest
          const placed: number[] = [];
          return SERIES.map((s) => {
            const l = lastOf(s.key);
            if (!l) return null;
            const yy = y(priceAt(l.tick));
            if (placed.some((p) => Math.abs(p - yy) < 13)) return null;
            placed.push(yy);
            return (
              <text key={s.key} x={x(t1) + 8} y={yy} dy="0.32em" fontSize={11} fill="var(--ink-2)" className="num">
                {fmtNum(priceAt(l.tick), 1)}
              </text>
            );
          });
        })()}
        {hover !== null && hoverT !== null ? (
          <line x1={hover} x2={hover} y1={m.top} y2={m.top + ih} stroke="var(--ink-3)" strokeWidth={1} />
        ) : null}
      </svg>
      {hover !== null && hoverT !== null ? (
        <Tooltip
          left={Math.min(Math.max(hover, 110), w - 110)}
          top={m.top + 10}
          time={timeLabel(hoverT)}
          rows={SERIES.map((s) => ({ ...s, tick: at(sorted[s.key], hoverT) }))}
        />
      ) : null}
    </div>
  );
}

function Tooltip({
  left,
  top,
  time,
  rows,
}: {
  left: number;
  top: number;
  time: string;
  rows: { key: SeriesKey; label: string; color: string; tick?: number }[];
}) {
  const ref = rows.find((r) => r.key === "reference")?.tick;
  return (
    <div className="tip" style={{ left, top: top + 80 }}>
      <div style={{ opacity: 0.6, marginBottom: 4 }}>{time}</div>
      {rows.map((r) => (
        <div key={r.key}>
          <span className="key" style={{ background: r.color }} />
          <b>{r.tick === undefined ? "—" : fmtNum(priceAt(r.tick), 2)}</b>
          {r.key !== "reference" && r.tick !== undefined && ref !== undefined ? (
            <span className="k">{fmtNum(bpsBetween(r.tick, ref), 0)} bp vs ref</span>
          ) : null}
          <span className="k">{r.label.split(" · ")[0]}</span>
        </div>
      ))}
    </div>
  );
}
