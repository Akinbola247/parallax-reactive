"use client";

import { useEffect, useMemo, useState } from "react";
import { replayBench as benchArb, deployments } from "@/lib/data";
import { useLive } from "@/lib/live";
import { priceAt, bpsBetween, fmtNum, fmtInt } from "@/lib/format";
import type { ArbRecord } from "@/lib/types";
import { DivergenceChart, type Pt } from "./DivergenceChart";
import { FeeMeter } from "./FeeMeter";
import { DEFAULT_CONFIG, feeFor } from "./FeeCurve";

type Mode = "live" | "replay";
type Trade = { t: number; pool: "shielded" | "control"; pnl: number; fee: number };

/** Replay model built from the committed benchmark run. */
function useReplayModel() {
  return useMemo(() => {
    const rows = benchArb.rows.filter((r) => !r.error && r.origin.timestampMs);
    const reference: Pt[] = [];
    const shielded: Pt[] = [];
    const control: Pt[] = [];
    const arrivals: { t: number; label: string; tick: number; originMs: number }[] = [];
    const trades: Trade[] = [];
    for (const r of rows) {
      const t0 = r.origin.timestampMs!;
      reference.push({ t: t0 - 1, tick: r.fromTick }, { t: t0, tick: r.toTick ?? r.fromTick });
      if (r.destination.seenAt && r.origin.seenAt)
        arrivals.push({ t: t0 + (r.destination.seenAt - r.origin.seenAt), label: `#${r.i}`, tick: r.toTick ?? r.fromTick, originMs: t0 });
      const all: ArbRecord[] = [...(r.arbs ?? []), ...(r.postArbs ?? [])];
      for (const a of all) {
        if (a.status !== "success" || !a.timestamp) continue;
        // place trades inside their 1 s block using the observer offset when it is finer
        const t = Math.max(a.timestamp * 1000, t0 + 1);
        const series = a.pool === "shielded" ? shielded : control;
        if (!series.length) series.push({ t: t0 - 1, tick: a.poolTickBefore });
        series.push({ t, tick: a.tickAfter ?? a.targetTick });
        trades.push({ t, pool: a.pool, pnl: -(a.pnlQuote ?? 0), fee: a.feePaidPips ?? 0 });
      }
    }
    if (!reference.length) reference.push({ t: Date.now(), tick: 80067 });
    const start = Math.min(...reference.map((p) => p.t));
    const end = Math.max(...reference.map((p) => p.t), ...arrivals.map((a) => a.t), ...trades.map((x) => x.t)) + 1500;
    return { reference, shielded, control, arrivals, trades, start, end, mode: benchArb.meta?.mode ?? "testnet" };
  }, []);
}

const upTo = (xs: Pt[], t: number) => xs.filter((p) => p.t <= t);
const last = (xs: Pt[]) => xs[xs.length - 1]?.tick;

export function Instrument() {
  const canLive = deployments.deployed;
  const [mode, setMode] = useState<Mode>(canLive ? "live" : "replay");
  const live = useLive(mode === "live");
  const rp = useReplayModel();
  const [cursor, setCursor] = useState(rp.end);
  const [playing, setPlaying] = useState(false);

  // replay plays the benchmark back at 6x real time
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const step = (now: number) => {
      const dt = (now - prev) * 6;
      prev = now;
      setCursor((c) => {
        const n = c + dt;
        if (n >= rp.end) {
          setPlaying(false);
          return rp.end;
        }
        return n;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, rp.end]);

  let view: {
    series: { reference: Pt[]; shielded: Pt[]; control: Pt[] };
    arrivals: { t: number; label: string }[];
    refTick?: number;
    shieldedTick?: number;
    controlTick?: number;
    hookRefTick?: number;
    feeShielded?: number;
    lp: { shielded: number; control: number };
    counts: { shielded: number; control: number; surged: number };
    timeLabel?: (t: number) => string;
  };

  if (mode === "live") {
    const lpOf = (pool: "shielded" | "control") =>
      live.swaps
        .filter((s) => s.pool === pool)
        .reduce((acc, s) => {
          const ref = last(upTo(live.series.reference, s.t)) ?? live.refTick ?? s.tick;
          return acc - (s.quote + s.base * priceAt(ref));
        }, 0);
    const buyGap = live.refTick !== undefined && live.shieldedTick !== undefined ? live.refTick - live.shieldedTick : 0;
    view = {
      series: live.series,
      arrivals: live.loops.map((l) => ({ t: l.destTs * 1000, label: `seq ${l.seq}` })),
      refTick: live.refTick,
      shieldedTick: live.shieldedTick,
      controlTick: live.controlTick,
      hookRefTick: live.hookRefTick,
      feeShielded: live.fee ? (buyGap >= 0 ? live.fee.shieldedBuy : live.fee.shieldedSell) : undefined,
      lp: { shielded: lpOf("shielded"), control: lpOf("control") },
      counts: {
        shielded: live.swaps.filter((s) => s.pool === "shielded").length,
        control: live.swaps.filter((s) => s.pool === "control").length,
        surged: live.telemetry?.surgedSwaps ?? 0,
      },
    };
  } else {
    const c = cursor;
    const ref = upTo(rp.reference, c);
    const sh = upTo(rp.shielded, c);
    const ct = upTo(rp.control, c);
    const arrived = rp.arrivals.filter((a) => a.t <= c);
    const hookRef = arrived[arrived.length - 1];
    const tr = rp.trades.filter((x) => x.t <= c);
    const refTick = last(ref);
    const shTick = last(sh);
    const gap = hookRef && shTick !== undefined ? Math.abs(hookRef.tick - shTick) : 0;
    view = {
      series: { reference: ref, shielded: sh, control: ct },
      arrivals: arrived,
      refTick,
      shieldedTick: shTick,
      controlTick: last(ct),
      hookRefTick: hookRef?.tick,
      feeShielded: hookRef ? feeFor(DEFAULT_CONFIG, gap, Math.max(0, c - hookRef.t)) : DEFAULT_CONFIG.baseFee,
      lp: {
        shielded: tr.filter((x) => x.pool === "shielded").reduce((a, x) => a + x.pnl, 0),
        control: tr.filter((x) => x.pool === "control").reduce((a, x) => a + x.pnl, 0),
      },
      counts: {
        shielded: tr.filter((x) => x.pool === "shielded").length,
        control: tr.filter((x) => x.pool === "control").length,
        surged: tr.filter((x) => x.pool === "shielded" && x.fee > DEFAULT_CONFIG.baseFee).length,
      },
      timeLabel: (t: number) => {
        const s = Math.max(0, Math.round((t - rp.start) / 1000));
        return `+${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      },
    };
  }

  const div = (t?: number) => (t !== undefined && view.refTick !== undefined ? bpsBetween(t, view.refTick) : undefined);

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <div className="seg" role="group" aria-label="Data source">
          <button aria-pressed={mode === "live"} disabled={!canLive} onClick={() => setMode("live")}>
            Live
          </button>
          <button aria-pressed={mode === "replay"} onClick={() => setMode("replay")}>
            Replay
          </button>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {mode === "live" ? (
            <span className="chip">
              <span className={`dot ${live.status === "live" ? "live" : ""}`} />
              {live.status === "live" ? `live · ${new Date(live.updatedAt!).toLocaleTimeString("en-GB")}` : live.status}
            </span>
          ) : (
            <>
              <span className="chip">
                {rp.mode === "fork" ? "replay · local fork rehearsal (emulated relay)" : "replay · testnet benchmark"}
              </span>
              <button className="ghost-btn" onClick={() => (setCursor(rp.start), setPlaying(true))}>
                {playing ? "Playing ×6" : "Play benchmark ▸"}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="readouts" style={{ marginBottom: 20 }}>
        <Readout label="Reference · Base" value={view.refTick !== undefined ? fmtNum(priceAt(view.refTick), 2) : "—"} unit="pUSD" />
        <Readout label="Hook's reference" value={view.hookRefTick !== undefined ? fmtNum(priceAt(view.hookRefTick), 2) : "—"} unit="pUSD" />
        <Readout label="Shielded · divergence" value={fmtNum(div(view.shieldedTick), 1)} unit="bp" />
        <Readout label="Control · divergence" value={fmtNum(div(view.controlTick), 1)} unit="bp" />
      </div>

      <div className="panel panel-body" style={{ marginBottom: 16 }}>
        <DivergenceChart series={view.series} arrivals={view.arrivals} timeLabel={view.timeLabel} />
        {mode === "replay" ? (
          <input
            type="range"
            min={rp.start}
            max={rp.end}
            value={cursor}
            onChange={(e) => (setPlaying(false), setCursor(Number(e.target.value)))}
            aria-label="Replay position"
            style={{ width: "100%", accentColor: "var(--signal)", marginTop: 8 }}
          />
        ) : null}
        {mode === "live" && live.status === "error" ? <p className="note">RPC error: {live.error}</p> : null}
      </div>

      <div className="grid-2">
        <PoolCard
          name="Shielded pool"
          color="var(--signal)"
          tick={view.shieldedTick}
          divergence={div(view.shieldedTick)}
          fee={view.feeShielded}
          lp={view.lp.shielded}
          swaps={view.counts.shielded}
          extra={mode === "live" ? `${fmtInt(view.counts.surged)} surged since deploy` : `${fmtInt(view.counts.surged)} paid a surge`}
        />
        <PoolCard
          name="Control pool"
          color="var(--steel)"
          tick={view.controlTick}
          divergence={div(view.controlTick)}
          fee={DEFAULT_CONFIG.baseFee}
          lp={view.lp.control}
          swaps={view.counts.control}
          extra="shield disabled, same liquidity"
        />
      </div>
    </div>
  );
}

function Readout({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div>
      <div className="readout-label">{label}</div>
      <div className="readout-value">
        {value}
        <span className="readout-unit">{unit}</span>
      </div>
    </div>
  );
}

function PoolCard(p: { name: string; color: string; tick?: number; divergence?: number; fee?: number; lp: number; swaps: number; extra: string }) {
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="pool-head">
          <span className="swatch" style={{ background: p.color }} />
          <h3>{p.name}</h3>
        </span>
        <span className="num" style={{ fontSize: 13, color: "var(--ink-2)" }}>
          {p.tick !== undefined ? `${fmtNum(priceAt(p.tick), 2)} pUSD` : "—"}
        </span>
      </div>
      <div className="panel-body" style={{ display: "grid", gap: 18 }}>
        <FeeMeter fee={p.fee} label="Fee on the arbitrage leg now" />
        <dl className="kv" style={{ margin: 0 }}>
          <dt>LP P&amp;L vs reference (arbitrage flow)</dt>
          <dd style={{ color: p.lp < 0 ? "var(--signal-ink)" : "var(--ink)" }}>
            {p.lp >= 0 ? "+" : "−"}
            {fmtNum(Math.abs(p.lp), 2)} pUSD
          </dd>
          <dt>Divergence from Base</dt>
          <dd>{fmtNum(p.divergence, 1)} bp</dd>
          <dt>Swaps in window</dt>
          <dd>
            {fmtInt(p.swaps)} · {p.extra}
          </dd>
        </dl>
      </div>
    </div>
  );
}
