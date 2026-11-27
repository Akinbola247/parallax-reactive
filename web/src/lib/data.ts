import deploymentsJson from "@/data/deployments.json";
import benchLatencyJson from "@/data/bench-latency.json";
import benchArbJson from "@/data/bench-arb.json";
import type { Bench, Deployments } from "./types";

export const deployments = deploymentsJson as Deployments;
export const benchLatency = benchLatencyJson as unknown as Bench;
export const benchArb = benchArbJson as unknown as Bench;

/** Per-shock latency breakdown, derived from a bench run. */
export type Trace = {
  i: number;
  dir: "up" | "down";
  ticks: number;
  fromTick: number;
  toTick: number;
  originHash: string;
  reactiveHash: string;
  destHash: string;
  // observer clock, ms relative to the origin receipt being seen
  submitted: number;
  reactiveSeen: number;
  destSeen: number;
  // chain clock, ms relative to the Base block time of the origin swap
  reactiveChain: number;
  destChain: number;
  originBlock: number;
  reactiveBlock: number;
  destBlock: number;
};

export function traces(b: Bench): Trace[] {
  return b.rows
    .filter((r) => !r.error && r.origin.seenAt && r.reactive.seenAt && r.destination.seenAt)
    .map((r) => ({
      i: r.i,
      dir: r.dir,
      ticks: r.ticks,
      fromTick: r.fromTick,
      toTick: r.toTick ?? r.fromTick,
      originHash: r.origin.hash!,
      reactiveHash: r.reactive.hash!,
      destHash: r.destination.hash!,
      submitted: r.origin.submittedAt - r.origin.seenAt!,
      reactiveSeen: r.reactive.seenAt! - r.origin.seenAt!,
      destSeen: r.destination.seenAt! - r.origin.seenAt!,
      reactiveChain: r.reactive.timestamp! * 1000 - r.origin.timestampMs!,
      destChain: r.destination.timestamp! * 1000 - r.origin.timestampMs!,
      originBlock: r.origin.block!,
      reactiveBlock: r.reactive.block!,
      destBlock: r.destination.block!,
    }));
}
