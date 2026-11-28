"use client";

import { useEffect, useRef, useState } from "react";
import { EXPLORER, fmtMs, short } from "@/lib/format";
import { useWidth } from "./useWidth";

export type PlayerStage = { t: number; hash?: string; block?: number };
export type PlayerLoop = {
  origin: PlayerStage;
  reactive: PlayerStage;
  destination: PlayerStage;
  chain?: { reactive: number; destination: number };
};

const LANES = [
  { key: "origin", name: "Base Sepolia", sub: "origin swap · 200 ms blocks", cadence: 200, href: EXPLORER.base },
  { key: "reactive", name: "Reactive Lasna", sub: "react() · ~1 s blocks", cadence: 1000, href: EXPLORER.lasna },
  { key: "destination", name: "Unichain Sepolia", sub: "callback · 1 s blocks", cadence: 1000, href: EXPLORER.uni },
] as const;

/**
 * One loop on a shared time axis. The playhead runs at wall-clock speed, so the
 * viewer feels the latency rather than reading it.
 */
export function LoopPlayer({ loop, title, span: spanIn }: { loop: PlayerLoop; title: string; span?: number }) {
  const [play, setPlay] = useState(0);
  const [run, setRun] = useState(0);
  const span = spanIn ?? Math.ceil((Math.max(4000, loop.destination.t) + 600) / 1000) * 1000;
  const raf = useRef<number | null>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPlay(span);
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = now - start;
      setPlay(Math.min(t, span));
      if (t < span) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [run, span, loop]);

  return (
    <div className="panel" style={{ minWidth: 0 }}>
      <div className="panel-head">
        <span className="eyebrow">{title}</span>
        <button className="ghost-btn" onClick={() => setRun((r) => r + 1)} aria-label="Replay this loop in real time">
          Replay ▸
        </button>
      </div>
      <div className="panel-body">
        <Timeline loop={loop} span={span} play={play} />
        <div className="stage-grid">
          {LANES.map((l) => {
            const s = loop[l.key];
            const prev = l.key === "reactive" ? loop.origin : l.key === "destination" ? loop.reactive : undefined;
            const chainT = l.key === "origin" ? 0 : loop.chain?.[l.key];
            return (
              <div key={l.key} className="stage-cell">
                <div className="readout-label">{l.name}</div>
                <div className="readout-value">
                  {l.key === "origin" ? "0" : fmtMs(s.t)}
                  <span className="readout-unit">ms</span>
                </div>
                <div className="num" style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 6 }}>
                  {prev ? `+${fmtMs(s.t - prev.t)} ms this hop` : "loop origin"}
                </div>
                {chainT !== undefined && l.key !== "origin" ? (
                  <div className="num" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                    chain clock {chainT >= 0 ? "+" : ""}
                    {fmtMs(chainT)} ms
                  </div>
                ) : null}
                {s.block ? (
                  <div className="num" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                    block {s.block.toLocaleString("en-US")}
                  </div>
                ) : null}
                {s.hash ? (
                  <a className="num" style={{ fontSize: 12 }} href={l.href(s.hash)} target="_blank" rel="noreferrer">
                    {short(s.hash)} ↗
                  </a>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Timeline({ loop, span, play }: { loop: PlayerLoop; span: number; play: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = Math.max(280, width);
  const narrow = w < 560;
  const labelW = narrow ? 10 : 150;
  const iw = w - labelW - 16;
  const laneH = narrow ? 52 : 46;
  const h = laneH * 3 + 30;
  const x = (t: number) => labelW + (t / span) * iw;
  const pts = LANES.map((l, i) => ({ t: loop[l.key].t, y: i * laneH + laneH / 2 + (narrow ? 6 : 0) }));
  const seconds = Array.from({ length: span / 1000 + 1 }, (_, i) => i * 1000);

  return (
    <div ref={ref} style={{ marginBottom: 16 }}>
      <svg width={w} height={h} role="img" aria-label={`Loop timeline: Lasna at ${Math.round(loop.reactive.t)} ms, Unichain at ${Math.round(loop.destination.t)} ms`}>
        {LANES.map((l, i) => {
          const y = i * laneH;
          const ticks = [];
          for (let t = 0; t <= span; t += l.cadence) ticks.push(t);
          return (
            <g key={l.key}>
              <line x1={labelW} x2={labelW + iw} y1={y + laneH - 0.5} y2={y + laneH - 0.5} stroke="var(--rule)" />
              {ticks.map((t) => (
                <line key={t} x1={x(t)} x2={x(t)} y1={y + laneH - 1} y2={y + laneH - (l.cadence === 200 ? 5 : 9)} stroke="var(--rule-strong)" />
              ))}
              {!narrow ? (
                <>
                  <text x={0} y={y + laneH / 2 - 2} fontSize={12} fill="var(--ink)" fontWeight={600}>
                    {l.name}
                  </text>
                  <text x={0} y={y + laneH / 2 + 13} fontSize={10.5} fill="var(--ink-3)" className="num">
                    {l.sub}
                  </text>
                </>
              ) : (
                <text x={w - 2} y={y + 12} fontSize={10.5} fill="var(--ink-3)" className="num" textAnchor="end">
                  {l.name}
                </text>
              )}
            </g>
          );
        })}
        {seconds.map((t) => (
          <text key={t} x={x(t)} y={h - 8} fontSize={10.5} textAnchor="middle" fill="var(--ink-3)" className="num">
            {t / 1000}s
          </text>
        ))}
        {pts.slice(1).map((p, i) => {
          const a = pts[i];
          if (play < a.t) return null;
          const f = Math.min(1, (play - a.t) / Math.max(1, p.t - a.t));
          return (
            <line key={i} x1={x(a.t)} y1={a.y} x2={x(a.t + (p.t - a.t) * f)} y2={a.y + (p.y - a.y) * f} stroke="var(--signal)" strokeWidth={2} strokeLinecap="round" />
          );
        })}
        {pts.map((p, i) =>
          play >= p.t ? (
            <g key={i}>
              <circle cx={x(p.t)} cy={p.y} r={5} fill="var(--signal)" stroke="var(--paper)" strokeWidth={2} />
              <text
                x={x(p.t) > w - 90 ? x(p.t) - 9 : x(p.t) + 9}
                textAnchor={x(p.t) > w - 90 ? "end" : "start"}
                y={p.y - 8}
                fontSize={11}
                fill="var(--ink)"
                className="num"
              >
                {fmtMs(p.t)} ms
              </text>
            </g>
          ) : null,
        )}
        <line x1={x(play)} x2={x(play)} y1={0} y2={laneH * 3} stroke="var(--ink)" strokeWidth={1} opacity={play >= span ? 0 : 0.6} />
      </svg>
    </div>
  );
}
