export type Stage = {
  hash?: string;
  block?: number;
  timestamp?: number;
  timestampMs?: number;
  seenAt?: number;
  txIndex?: number;
};

export type ArbRecord = {
  pool: "shielded" | "control";
  hash: string;
  decidedAt: number;
  sentAt: number;
  refTick: number;
  poolTickBefore: number;
  gapTicks: number;
  previewFeePips: number;
  targetTick: number;
  block?: number;
  txIndex?: number;
  timestamp?: number;
  status?: string;
  feePaidPips?: number;
  baseDelta?: number;
  quoteDelta?: number;
  pnlQuote?: number;
  tickAfter?: number;
};

export type BenchRow = {
  i: number;
  dir: "up" | "down";
  ticks: number;
  fromTick: number;
  toTick?: number;
  origin: Stage & { submittedAt: number; sentAt: number };
  reactive: Stage & { seq?: number; tick?: number };
  destination: Stage & { onchainLoopMs?: number };
  arbs?: ArbRecord[];
  postArbs?: ArbRecord[];
  error?: string;
};

export type Bench = {
  meta: { mode: string; label: string; startedAt: string; pollMs: number; withArb: boolean; reactionMs: number };
  rows: BenchRow[];
};

export type Deployments = {
  deployed: boolean;
  network?: string;
  origin?: {
    chainId: number;
    poolManager: string;
    pETH: string;
    pUSD: string;
    poolId: `0x${string}`;
    baseIsCurrency0: boolean;
    fee: number;
    tickSpacing: number;
    deployBlock: number;
  };
  reactive?: Record<string, string | number> & { diamond: string; deployBlock: number };
  hook?: Record<string, string | number | boolean> & {
    hook: string;
    pETH: string;
    pUSD: string;
    shieldedPoolId: `0x${string}`;
    controlPoolId: `0x${string}`;
    shieldedTickSpacing: number;
    controlTickSpacing: number;
    baseIsCurrency0: boolean;
    deployBlock: number;
  };
  faucet?: { chainId: number; faucet: string };
  txs?: { label: string; chain: "base" | "lasna" | "uni"; hash: string }[];
};
