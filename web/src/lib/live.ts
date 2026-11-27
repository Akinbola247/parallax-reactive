"use client";

import { useEffect, useRef, useState } from "react";
import { createPublicClient, http, parseAbi, parseAbiItem, type Hex, type PublicClient } from "viem";
import { deployments } from "./data";

const RPC = {
  base: process.env.NEXT_PUBLIC_RPC_BASE || "https://sepolia.base.org",
  uni: process.env.NEXT_PUBLIC_RPC_UNI || "https://sepolia.unichain.org",
  lasna: process.env.NEXT_PUBLIC_RPC_LASNA || "https://lasna-rpc.rnk.dev/",
};
const STATE_VIEW = {
  base: "0x571291b572ed32ce6751a2cb2486ebee8defb9b4",
  uni: "0xc199f1072a74d4e905aba1a84d9a45e2546b6222",
} as const;

const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
]);
const hookAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct Reference { int24 tick; uint160 originSqrtPriceX96; uint64 seq; uint64 originBlock; uint64 originTimestampMs; uint64 reactiveBlock; uint64 reactiveTimestamp; uint64 receivedAt; bytes32 originTxHash; }",
  "struct Telemetry { uint64 loopsClosed; uint64 staleCallbacks; uint64 surgedSwaps; uint64 baseSwaps; uint64 lastLoopLatencyMs; }",
  "function previewFee(PoolKey key, bool zeroForOne) view returns (uint24 fee, int24 gapTicks, bool toward, uint256 decay, int24 poolCanonicalTick)",
  "function currentReference() view returns (Reference)",
  "function telemetry() view returns (Telemetry)",
]);
const swapEvent = parseAbiItem(
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
);
const refUpdated = parseAbiItem(
  "event ReferenceUpdated(uint64 indexed seq, int24 tick, uint160 originSqrtPriceX96, uint64 originBlock, uint64 originTimestampMs, bytes32 indexed originTxHash, uint64 reactiveBlock, uint64 reactiveTimestamp, uint64 destTimestamp, uint64 loopLatencyMs)",
);
const refForwarded = parseAbiItem(
  "event ReferenceForwarded(uint64 indexed seq, int24 tick, int24 moveTicks, uint64 originBlock, uint64 originTimestampMs, bytes32 indexed originTxHash)",
);

export type PricePoint = { t: number; tick: number };
export type LiveLoop = {
  seq: number;
  tick: number;
  originHash: string;
  originMs: number;
  reactiveHash?: string;
  reactiveTs?: number;
  destHash: string;
  destTs: number;
};
export type LiveSwap = { t: number; pool: "shielded" | "control"; base: number; quote: number; tick: number; hash: string };

export type LiveState = {
  status: "off" | "connecting" | "live" | "error";
  error?: string;
  updatedAt?: number;
  refTick?: number;
  shieldedTick?: number;
  controlTick?: number;
  hookRefTick?: number;
  hookRefSeq?: number;
  hookRefAgeS?: number;
  telemetry?: { loopsClosed: number; surgedSwaps: number; baseSwaps: number; lastLoopLatencyMs: number };
  fee?: { shieldedBuy: number; shieldedSell: number; gap: number };
  series: { reference: PricePoint[]; shielded: PricePoint[]; control: PricePoint[] };
  loops: LiveLoop[];
  swaps: LiveSwap[];
};

const canonical = (t: number, baseIsCurrency0: boolean) => (baseIsCurrency0 ? t : -t);

function sortPair(a: string, b: string): [`0x${string}`, `0x${string}`] {
  return (BigInt(a) < BigInt(b) ? [a, b] : [b, a]) as [`0x${string}`, `0x${string}`];
}

async function anchor(c: PublicClient) {
  const raw = (await c.request({ method: "eth_getBlockByNumber", params: ["latest", false] })) as {
    number: Hex;
    timestamp: Hex;
    timestampMs?: Hex;
  };
  return {
    block: BigInt(raw.number),
    ms: raw.timestampMs ? Number(BigInt(raw.timestampMs)) : Number(BigInt(raw.timestamp)) * 1000,
  };
}

async function logsChunked<T>(fetcher: (from: bigint, to: bigint) => Promise<T[]>, from: bigint, to: bigint, size = 9_000n) {
  const out: T[] = [];
  for (let a = from; a <= to; a += size) {
    const b = a + size - 1n > to ? to : a + size - 1n;
    out.push(...(await fetcher(a, b)));
  }
  return out;
}

export function useLive(enabled: boolean, pollMs = 3000): LiveState {
  const [state, setState] = useState<LiveState>({ status: "off", series: { reference: [], shielded: [], control: [] }, loops: [], swaps: [] });
  const cursor = useRef<{ base?: bigint; uni?: bigint; lasna?: bigint }>({});
  const acc = useRef<LiveState>(state);

  useEffect(() => {
    if (!enabled || !deployments.deployed || !deployments.origin || !deployments.hook) return;
    const o = deployments.origin;
    const h = deployments.hook;
    const r = deployments.reactive!;
    const base = createPublicClient({ transport: http(RPC.base, { batch: true }) });
    const uni = createPublicClient({ transport: http(RPC.uni, { batch: true }) });
    const lasna = createPublicClient({ transport: http(RPC.lasna) });
    const [c0, c1] = sortPair(h.pETH, h.pUSD);
    const key = (ts: number) => ({ currency0: c0, currency1: c1, fee: 0x800000, tickSpacing: ts, hooks: h.hook as `0x${string}` });
    const shieldedKey = key(h.shieldedTickSpacing);
    const buyZeroForOne = !h.baseIsCurrency0; // buying pETH pushes the canonical price up
    let stopped = false;
    acc.current = { ...acc.current, status: "connecting" };
    setState(acc.current);

    async function tick() {
      try {
        const [bA, uA] = await Promise.all([anchor(base), anchor(uni)]);
        const baseTime = (blk: bigint) => bA.ms - Number(bA.block - blk) * 200;
        const uniTime = (blk: bigint) => uA.ms - Number(uA.block - blk) * 1000;
        const [refSlot, sSlot, cSlot, hookRef, tel, feeBuy, feeSell] = await Promise.all([
          base.readContract({ address: STATE_VIEW.base, abi: stateViewAbi, functionName: "getSlot0", args: [o.poolId] }),
          uni.readContract({ address: STATE_VIEW.uni, abi: stateViewAbi, functionName: "getSlot0", args: [h.shieldedPoolId] }),
          uni.readContract({ address: STATE_VIEW.uni, abi: stateViewAbi, functionName: "getSlot0", args: [h.controlPoolId] }),
          uni.readContract({ address: h.hook as `0x${string}`, abi: hookAbi, functionName: "currentReference" }),
          uni.readContract({ address: h.hook as `0x${string}`, abi: hookAbi, functionName: "telemetry" }),
          uni.readContract({ address: h.hook as `0x${string}`, abi: hookAbi, functionName: "previewFee", args: [shieldedKey, buyZeroForOne] }),
          uni.readContract({ address: h.hook as `0x${string}`, abi: hookAbi, functionName: "previewFee", args: [shieldedKey, !buyZeroForOne] }),
        ]);

        // incremental history (last ~30 min on first load, never before deployment)
        const maxB = (a: bigint, b: bigint) => (a > b ? a : b);
        const bFrom = cursor.current.base ?? maxB(bA.block - 9_000n, BigInt(o.deployBlock));
        const uFrom = cursor.current.uni ?? maxB(uA.block - 1_800n, BigInt(h.deployBlock));
        const history = Promise.all([
          logsChunked((a, b) => base.getLogs({ address: o.poolManager as `0x${string}`, event: swapEvent, args: { id: o.poolId }, fromBlock: a, toBlock: b }), bFrom, bA.block),
          logsChunked(
            (a, b) =>
              uni.getLogs({ address: h.poolManager as `0x${string}`, event: swapEvent, args: { id: [h.shieldedPoolId, h.controlPoolId] }, fromBlock: a, toBlock: b }),
            uFrom,
            uA.block,
          ),
          logsChunked((a, b) => uni.getLogs({ address: h.hook as `0x${string}`, event: refUpdated, fromBlock: a, toBlock: b }), uFrom, uA.block),
        ]);
        // a failing log query must not blank the live readouts
        let historyOk = true;
        const [bLogs, uLogs, refLogs] = await history.catch(() => ((historyOk = false), [[], [], []] as [never[], never[], never[]]));
        if (historyOk) {
          cursor.current.base = bA.block + 1n;
          cursor.current.uni = uA.block + 1n;
        }

        const s = acc.current;
        const series = {
          reference: [...s.series.reference, ...bLogs.map((l) => ({ t: baseTime(l.blockNumber!), tick: canonical(Number(l.args.tick), o.baseIsCurrency0) }))],
          shielded: [...s.series.shielded],
          control: [...s.series.control],
        };
        const swaps = [...s.swaps];
        for (const l of uLogs) {
          const pool = l.args.id === h.shieldedPoolId ? "shielded" : "control";
          const t = uniTime(l.blockNumber!);
          const tickC = canonical(Number(l.args.tick), h.baseIsCurrency0);
          series[pool].push({ t, tick: tickC });
          const a0 = Number(l.args.amount0) / 1e18;
          const a1 = Number(l.args.amount1) / 1e18;
          swaps.push({ t, pool, base: h.baseIsCurrency0 ? a0 : a1, quote: h.baseIsCurrency0 ? a1 : a0, tick: tickC, hash: l.transactionHash! });
        }
        const loops = [...s.loops];
        const newLoops = refLogs.map((l) => ({
          seq: Number(l.args.seq),
          tick: Number(l.args.tick),
          originHash: l.args.originTxHash as string,
          originMs: Number(l.args.originTimestampMs),
          destHash: l.transactionHash as string,
          destTs: Number(l.args.destTimestamp),
          reactiveTs: Number(l.args.reactiveTimestamp),
        })) as LiveLoop[];
        if (newLoops.length) {
          // find the Lasna react() tx for each new loop
          const lHead = await lasna.getBlockNumber();
          const from = cursor.current.lasna ?? lHead - 2_000n;
          const fwd = await logsChunked((a, b) => lasna.getLogs({ address: r.diamond as `0x${string}`, event: refForwarded, fromBlock: a, toBlock: b }), from, lHead, 5_000n);
          cursor.current.lasna = lHead + 1n;
          for (const nl of newLoops) {
            const f = fwd.find((x) => (x.args.originTxHash as string)?.toLowerCase() === nl.originHash.toLowerCase());
            if (f) nl.reactiveHash = f.transactionHash!;
          }
          loops.push(...newLoops);
        }

        const trim = <T extends { t: number }>(xs: T[]) => xs.filter((x) => x.t > Date.now() - 45 * 60_000);
        const now = Math.floor(Date.now() / 1000);
        acc.current = {
          status: "live",
          updatedAt: Date.now(),
          refTick: canonical(Number(refSlot[1]), o.baseIsCurrency0),
          shieldedTick: canonical(Number(sSlot[1]), h.baseIsCurrency0),
          controlTick: canonical(Number(cSlot[1]), h.baseIsCurrency0),
          hookRefTick: Number(hookRef.tick),
          hookRefSeq: Number(hookRef.seq),
          hookRefAgeS: hookRef.receivedAt ? now - Number(hookRef.receivedAt) : undefined,
          telemetry: {
            loopsClosed: Number(tel.loopsClosed),
            surgedSwaps: Number(tel.surgedSwaps),
            baseSwaps: Number(tel.baseSwaps),
            lastLoopLatencyMs: Number(tel.lastLoopLatencyMs),
          },
          fee: { shieldedBuy: Number(feeBuy[0]), shieldedSell: Number(feeSell[0]), gap: Number(feeBuy[1]) },
          series: { reference: trim(series.reference), shielded: trim(series.shielded), control: trim(series.control) },
          loops: loops.slice(-40),
          swaps: trim(swaps).slice(-400),
        };
        if (!stopped) setState(acc.current);
      } catch (e) {
        acc.current = { ...acc.current, status: "error", error: (e as Error).message?.slice(0, 160) };
        if (!stopped) setState(acc.current);
      }
    }

    tick();
    const id = setInterval(tick, pollMs);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [enabled, pollMs]);

  return state;
}
