import deploymentsJson from "@/data/deployments.json";
import type { Deployments } from "./types";
import { benches } from "./loops";

export const deployments = deploymentsJson as Deployments;

/** The run the Live page replays: the arbitrage race if present, else the latency run. */
export const replayBench = benches.arb.rows.length ? benches.arb : benches.latency;
