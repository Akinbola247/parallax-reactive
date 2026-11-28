import benchLatencyJson from "@/data/bench-latency.json";
import benchArbJson from "@/data/bench-arb.json";
import benchArbSlowJson from "@/data/bench-arb-slow.json";
import type { ArbRecord, Bench, BenchRow } from "./types";
import { percentile } from "./format";

export const benches = {
  latency: benchLatencyJson as unknown as Bench,
  arb: benchArbJson as unknown as Bench,
  arbSlow: benchArbSlowJson as unknown as Bench,
};

export type RunKey = keyof typeof benches;
export const RUN_LABEL: Record<RunKey, string> = {
  latency: "Latency benchmark",
  arb: "Arbitrage race, bot reacts immediately",
  arbSlow: "Arbitrage race, bot reacts after 3 s",
};

/** One closed loop: Base swap → Lasna react() → Unichain callback. */
export type Loop = {
  id: number;
  run: RunKey;
  dir: "up" | "down";
  moveTicks: number;
  fromTick: number;
  toTick: number;
  origin: { hash: string; block: number; timestampMs: number; seenAt: number; submittedAt: number };
  reactive: { hash: string; block: number; timestamp: number; seenAt: number; seq?: number };
  destination: { hash: string; block: number; timestamp: number; seenAt: number; onchainLoopMs?: number; txIndex?: number };
  /** observer clock, ms after the Base receipt was seen */
  observer: { reactive: number; destination: number; submitToReceipt: number };
  /** chain clock, ms after the Base block time (Lasna and Unichain report whole seconds) */
  chain: { reactive: number; destination: number };
  arbs: ArbRecord[];
  postArbs: ArbRecord[];
};

function toLoop(run: RunKey, r: BenchRow): Omit<Loop, "id"> | null {
  if (r.error || !r.origin.seenAt || !r.reactive.seenAt || !r.destination.seenAt || !r.origin.timestampMs) return null;
  return {
    run,
    dir: r.dir,
    moveTicks: Math.abs((r.toTick ?? r.fromTick) - r.fromTick) || r.ticks,
    fromTick: r.fromTick,
    toTick: r.toTick ?? r.fromTick,
    origin: { hash: r.origin.hash!, block: r.origin.block!, timestampMs: r.origin.timestampMs!, seenAt: r.origin.seenAt!, submittedAt: r.origin.submittedAt },
    reactive: { hash: r.reactive.hash!, block: r.reactive.block!, timestamp: r.reactive.timestamp!, seenAt: r.reactive.seenAt!, seq: r.reactive.seq },
    destination: {
      hash: r.destination.hash!,
      block: r.destination.block!,
      timestamp: r.destination.timestamp!,
      seenAt: r.destination.seenAt!,
      onchainLoopMs: r.destination.onchainLoopMs,
      txIndex: r.destination.txIndex,
    },
    observer: {
      reactive: r.reactive.seenAt! - r.origin.seenAt!,
      destination: r.destination.seenAt! - r.origin.seenAt!,
      submitToReceipt: r.origin.seenAt! - r.origin.submittedAt,
    },
    chain: { reactive: r.reactive.timestamp! * 1000 - r.origin.timestampMs!, destination: r.destination.timestamp! * 1000 - r.origin.timestampMs! },
    arbs: r.arbs ?? [],
    postArbs: r.postArbs ?? [],
  };
}

export const loops: Loop[] = (Object.keys(benches) as RunKey[])
  .flatMap((k) => benches[k].rows.map((r) => toLoop(k, r)).filter((x): x is Omit<Loop, "id"> => x !== null))
  .sort((a, b) => a.origin.timestampMs - b.origin.timestampMs)
  .map((l, i) => ({ ...l, id: i + 1 }));

export const loopById = (id: number) => loops.find((l) => l.id === id);

export type Stats = { n: number; p50: number; p95: number; min: number; max: number };
export function stats(xs: number[]): Stats {
  const f = xs.filter(Number.isFinite);
  return { n: f.length, p50: percentile(f, 50), p95: percentile(f, 95), min: Math.min(...f), max: Math.max(...f) };
}

export function latencyStats(ls: Loop[] = loops) {
  return {
    observerFull: stats(ls.map((l) => l.observer.destination)),
    observerToReactive: stats(ls.map((l) => l.observer.reactive)),
    observerHop2: stats(ls.map((l) => l.observer.destination - l.observer.reactive)),
    submitToReceipt: stats(ls.map((l) => l.observer.submitToReceipt)),
    chainFull: stats(ls.map((l) => l.chain.destination)),
  };
}

/** Arbitrage outcome per pool for one run. */
export function arbOutcome(run: RunKey) {
  const out = {
    shielded: { trades: 0, before: 0, after: 0, profit: 0, feeSum: 0, surged: 0 },
    control: { trades: 0, before: 0, after: 0, profit: 0, feeSum: 0, surged: 0 },
  };
  for (const l of loops.filter((x) => x.run === run)) {
    for (const a of [...l.arbs, ...l.postArbs]) {
      if (a.status !== "success") continue;
      const p = out[a.pool];
      const before = a.block! < l.destination.block || (a.block === l.destination.block && (a.txIndex ?? 0) < (l.destination.txIndex ?? 0));
      p.trades++;
      if (before) p.before++;
      else p.after++;
      p.profit += a.pnlQuote ?? 0;
      p.feeSum += a.feePaidPips ?? 0;
      if ((a.feePaidPips ?? 0) > 500) p.surged++;
    }
  }
  return out;
}
