"use client";

import { useState } from "react";
import { useWidth } from "./useWidth";

export type ShieldConfig = { baseFee: number; maxFee: number; deadbandTicks: number; captureBps: number; halfLifeMs: number };
export const DEFAULT_CONFIG: ShieldConfig = { baseFee: 500, maxFee: 100_000, deadbandTicks: 5, captureBps: 9000, halfLifeMs: 20_000 };

/** Same maths as LibShield.decayFactor / computeFee (piecewise-linear 2^-x). */
export function decay(elapsedMs: number, halfLifeMs: number) {
  const n = Math.floor(elapsedMs / halfLifeMs);
  if (n >= 60) return 0;
  const whole = Math.pow(2, -n);
  return whole - (whole * (elapsedMs % halfLifeMs)) / (2 * halfLifeMs);
}
export function feeFor(c: ShieldConfig, gapTicks: number, elapsedMs: number) {
  if (gapTicks <= c.deadbandTicks) return c.baseFee;
  const surge = ((gapTicks * 100 * c.captureBps) / 10_000) * decay(elapsedMs, c.halfLifeMs);
  return Math.min(c.maxFee, c.baseFee + surge);
}

export function FeeCurve({ config = DEFAULT_CONFIG }: { config?: ShieldConfig }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [elapsed, setElapsed] = useState(0);
  const w = Math.max(280, width);
  const h = 260;
  const m = { l: 44, r: 20, t: 16, b: 34 };
  const iw = w - m.l - m.r;
  const ih = h - m.t - m.b;
  const gMax = 400; // ticks (~4%)
  const fMax = 4.5; // percent
  const x = (g: number) => m.l + (g / gMax) * iw;
  const y = (pct: number) => m.t + (1 - pct / fMax) * ih;
  const pts = (el: number) =>
    Array.from({ length: 201 }, (_, i) => {
      const g = (i / 200) * gMax;
      return `${i ? "L" : "M"}${x(g).toFixed(1)},${y(feeFor(config, g, el) / 10_000).toFixed(1)}`;
    }).join("");
  const gx = [0, 100, 200, 300, 400];
  const fy = [0, 1, 2, 3, 4];
  const d = decay(elapsed, config.halfLifeMs);

  return (
    <div>
      <div ref={ref} style={{ position: "relative" }}>
        <svg width={w} height={h} role="img" aria-label="Surge fee as a function of divergence, at the selected time since the reference landed">
          {fy.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={m.l + iw} y1={y(v)} y2={y(v)} stroke="var(--rule)" />
              <text x={m.l - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--ink-3)" className="num">
                {v}%
              </text>
            </g>
          ))}
          {gx.map((g) => (
            <text key={g} x={x(g)} y={h - 12} textAnchor="middle" fontSize={11} fill="var(--ink-3)" className="num">
              {g / 100}%
            </text>
          ))}
          <text x={m.l + iw} y={h - 0} textAnchor="end" fontSize={10.5} fill="var(--ink-3)" className="num">
            divergence, pool vs reference
          </text>
          {/* arbitrage break-even: a fee equal to the divergence leaves no edge */}
          <line x1={x(0)} y1={y(0)} x2={x(gMax)} y2={y(gMax / 100)} stroke="var(--ink-3)" strokeWidth={1} />
          <text x={x(330)} y={y(3.3) - 8} fontSize={11} fill="var(--ink-2)" textAnchor="end">
            arbitrage break-even
          </text>
          <path d={pts(0)} fill="none" stroke="var(--rule-strong)" strokeWidth={2} />
          <path d={pts(elapsed)} fill="none" stroke="var(--signal)" strokeWidth={2} strokeLinejoin="round" />
          <text x={x(gMax) - 4} y={y(feeFor(config, gMax, elapsed) / 10_000) - 8} textAnchor="end" fontSize={11} fill="var(--ink)" className="num">
            t = {(elapsed / 1000).toFixed(0)} s
          </text>
          <line x1={m.l} x2={m.l + iw} y1={y(config.baseFee / 10_000)} y2={y(config.baseFee / 10_000)} stroke="var(--ink)" strokeWidth={1} opacity={0.5} />
          <text x={m.l + 6} y={y(config.baseFee / 10_000) - 6} fontSize={11} fill="var(--ink-2)">
            base fee {(config.baseFee / 10_000).toFixed(2)}%
          </text>
        </svg>
      </div>
      <label style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", gap: 12, alignItems: "center", marginTop: 8 }}>
        <span className="eyebrow">Time since the reference landed</span>
        <input
          type="range"
          min={0}
          max={60_000}
          step={500}
          value={elapsed}
          onChange={(e) => setElapsed(Number(e.target.value))}
          style={{ accentColor: "var(--signal)", width: "100%" }}
          aria-valuetext={`${(elapsed / 1000).toFixed(1)} seconds`}
        />
        <span className="num" style={{ minWidth: 120, textAlign: "right" }}>
          {(elapsed / 1000).toFixed(1)} s · ×{d.toFixed(2)}
        </span>
      </label>
      <p className="note" style={{ marginTop: 10 }}>
        Surge = divergence × {config.captureBps / 100}% capture × 2<sup>−t/{config.halfLifeMs / 1000}s</sup>, on top of the base fee, capped at{" "}
        {config.maxFee / 10_000}%. The grey curve is t = 0. Time is measured with block timestamps, never block counts, because a Base Sepolia block is 200 ms.
      </p>
    </div>
  );
}
