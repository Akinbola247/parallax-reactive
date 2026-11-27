import { fmtPct } from "@/lib/format";

/**
 * Horizontal meter for the fee an arbitrage swap would pay, on a ruler from 0 to
 * the configured cap. The base fee is a fixed hairline; the surge is the filled run.
 */
export function FeeMeter({ fee, base = 500, cap = 100_000, label }: { fee?: number; base?: number; cap?: number; label: string }) {
  const f = Math.min(fee ?? base, cap);
  const pct = (v: number) => `${(v / cap) * 100}%`;
  const ticks = Array.from({ length: 21 }, (_, i) => i);
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <span className="readout-label" style={{ margin: 0 }}>
          {label}
        </span>
        <span className="num" style={{ fontSize: 20 }}>
          {fmtPct(fee)}
          <span className="readout-unit">%</span>
        </span>
      </div>
      <div style={{ position: "relative", height: 26 }} role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={f} aria-label={label}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 6, height: 8, background: "var(--paper-3)", borderRadius: 2 }} />
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 6,
            height: 8,
            width: pct(f),
            background: f > base ? "var(--signal)" : "var(--ink-3)",
            borderRadius: 2,
            transition: "width 400ms cubic-bezier(.2,.7,.2,1)",
          }}
        />
        <div style={{ position: "absolute", left: pct(base), top: 2, width: 1, height: 16, background: "var(--ink)" }} title="base fee" />
        {ticks.map((i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: `${i * 5}%`,
              top: 18,
              width: 1,
              height: i % 5 === 0 ? 7 : 4,
              background: "var(--rule-strong)",
            }}
          />
        ))}
      </div>
      <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--ink-3)", marginTop: 2 }}>
        <span>0%</span>
        <span>{(cap / 20_000).toFixed(1)}%</span>
        <span>{(cap / 10_000).toFixed(0)}%</span>
      </div>
    </div>
  );
}
