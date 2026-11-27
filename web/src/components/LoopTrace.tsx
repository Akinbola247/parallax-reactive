"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EXPLORER, fmtMs, short, bpsBetween, fmtNum } from "@/lib/format";
import { useWidth } from "./useWidth";

export type TraceStage = { t: number; hash?: string; block?: number };
export type LoopTraceItem = {
  id: string;
  dir: "up" | "down";
  moveTicks: number;
  origin: TraceStage; // t = 0 by definition
  reactive: TraceStage;
  destination: TraceStage;
  clock: "observer" | "chain";
};

const LANES = [
  { key: "origin", name: "Base Sepolia", sub: "origin swap · 200 ms blocks", cadence: 200, href: EXPLORER.base },
  { key: "reactive", name: "Reactive Lasna", sub: "react() · ~1 s blocks", cadence: 1000, href: EXPLORER.lasna },
  { key: "destination", name: "Unichain Sepolia", sub: "callback · 1 s blocks", cadence: 1000, href: EXPLORER.uni },
] as const;

export function LoopTrace({ items, emptyText }: { items: LoopTraceItem[]; emptyText?: string }) {
  const [sel, setSel] = useState(0);
  const [play, setPlay] = useState(0); // playhead in ms
  const [playing, setPlaying] = useState(false);
  const raf = useRef<number | null>(null);
  const item = items[Math.min(sel, items.length - 1)];
  const span = useMemo(() => {
    const max = Math.max(4000, ...items.map((i) => i.destination.t));
    return Math.ceil((max + 400) / 1000) * 1000;
  }, [items]);

  // real-time replay of the selected loop: the playhead moves at wall-clock speed
  useEffect(() => {
    if (!playing || !item) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setPlay(span);
      setPlaying(false);
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = now - start;
      setPlay(Math.min(t, span));
      if (t < span) raf.current = requestAnimationFrame(step);
      else setPlaying(false);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [playing, item, span]);

  useEffect(() => {
    setPlay(0);
    setPlaying(true);
  }, [sel]);

  if (!items.length || !item) {
    return (
      <div className="panel panel-body">
        <span className="eyebrow">{emptyText ?? "No loops recorded yet"}</span>
      </div>
    );
  }

  return (
    <div className="trace-grid">
      <div className="panel" style={{ minWidth: 0 }}>
        <div className="panel-head">
          <span className="eyebrow">Shocks</span>
          <span className="eyebrow">{item.clock === "observer" ? "observer clock" : "chain clock"}</span>
        </div>
        <ol className="trace-list" role="listbox" aria-label="Recorded loops">
          {items.map((it, i) => (
            <li key={it.id}>
              <button role="option" aria-selected={i === sel} onClick={() => setSel(i)}>
                <span className="num" style={{ color: "var(--ink-3)" }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="num">
                  {it.dir === "up" ? "+" : "−"}
                  {it.moveTicks}t
                </span>
                <span className="num" style={{ textAlign: "right" }}>
                  {fmtMs(it.destination.t)} ms
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className="panel" style={{ minWidth: 0 }}>
        <div className="panel-head">
          <span className="eyebrow">
            Loop {String(sel + 1).padStart(2, "0")} · price {item.dir === "up" ? "up" : "down"} {fmtNum(Math.abs(bpsBetween(item.moveTicks, 0)), 0)} bp
          </span>
          <button className="ghost-btn" onClick={() => (setPlay(0), setPlaying(true))} aria-label="Replay this loop in real time">
            Replay ▸
          </button>
        </div>
        <div className="panel-body">
          <Timeline item={item} span={span} play={play} />
          <div className="stage-grid">
            {LANES.map((l) => {
              const s = item[l.key];
              const prev = l.key === "reactive" ? item.origin : l.key === "destination" ? item.reactive : undefined;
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
                  {s.hash ? (
                    <a className="num" style={{ fontSize: 12 }} href={l.href(s.hash)} target="_blank" rel="noreferrer">
                      {short(s.hash)} ↗
                    </a>
                  ) : (
                    <span className="num" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                      tx not indexed
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function Timeline({ item, span, play }: { item: LoopTraceItem; span: number; play: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = Math.max(280, width);
  const narrow = w < 560;
  const labelW = narrow ? 10 : 150;
  const iw = w - labelW - 16;
  const laneH = narrow ? 52 : 46;
  const h = laneH * 3 + 30;
  const x = (t: number) => labelW + (t / span) * iw;
  const pts = LANES.map((l, i) => ({ t: item[l.key].t, y: i * laneH + laneH / 2 + (narrow ? 6 : 0) }));
  const seconds = Array.from({ length: span / 1000 + 1 }, (_, i) => i * 1000);

  return (
    <div ref={ref} style={{ marginBottom: 16 }}>
      <svg width={w} height={h} role="img" aria-label={`Loop timeline: Lasna at ${Math.round(item.reactive.t)} ms, Unichain at ${Math.round(item.destination.t)} ms`}>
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
        {/* loop path, drawn up to the playhead */}
        {pts.slice(1).map((p, i) => {
          const a = pts[i];
          if (play < a.t) return null;
          const f = Math.min(1, (play - a.t) / Math.max(1, p.t - a.t));
          return (
            <line
              key={i}
              x1={x(a.t)}
              y1={a.y}
              x2={x(a.t + (p.t - a.t) * f)}
              y2={a.y + (p.y - a.y) * f}
              stroke="var(--signal)"
              strokeWidth={2}
              strokeLinecap="round"
            />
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
