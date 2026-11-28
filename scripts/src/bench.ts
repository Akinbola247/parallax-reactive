/**
 * bench: fires N price shocks on Base Sepolia and timestamps every stage of the
 * Parallax loop.
 *
 *   origin       shock tx included on Base Sepolia (block timestampMs, 200 ms blocks)
 *   reactive     react() tx on Reactive Lasna emitting ReferenceForwarded(originTxHash)
 *   destination  callback tx on Unichain Sepolia emitting ReferenceUpdated(originTxHash)
 *
 * Two clocks are recorded for each stage:
 *   - chain time: block timestamps (Base exposes ms; Lasna and Unichain are 1 s)
 *   - observer time: local wall clock when this process first saw the receipt/log,
 *     polling every POLL_MS. Observer deltas share one clock, so they are not
 *     affected by skew between chains.
 *
 *   npm run bench -- --n 30 --gap-ms 6000 [--with-arb] [--reaction-ms 0]
 */
import { mkdirSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { type Abi, type AbiEvent, type Address, type Hash, type Hex, type PublicClient } from "viem";
import { DATA_DIR, MODE, ROOT, EXPLORER, arg, clients, deployments, retry, sleep } from "./config.js";
import { hookAbi, reactiveAbi } from "./abis.js";
import { shock } from "./shock.js";
import { arbOnce, settle, type ArbRecord } from "./arb-bot.js";
import { originCanonicalTick } from "./pools.js";

const POLL_MS = Number(arg("poll-ms", "100"));
const STAGE_TIMEOUT_MS = 90_000;

export type Stage = { hash?: Hash; block?: number; timestamp?: number; timestampMs?: number; seenAt?: number; txIndex?: number };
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

async function blockTimestampMs(client: PublicClient, block: bigint): Promise<{ s: number; ms: number }> {
  const raw = await retry(async () => {
    const b = (await client.request({
      method: "eth_getBlockByNumber",
      params: [`0x${block.toString(16)}`, false],
    })) as { timestamp: Hex; timestampMs?: Hex } | null;
    if (!b) throw new Error(`block ${block} not found yet`);
    return b;
  });
  const s = Number(BigInt(raw.timestamp));
  return { s, ms: raw.timestampMs ? Number(BigInt(raw.timestampMs)) : s * 1000 };
}

async function waitReceipt(client: PublicClient, hash: Hash) {
  const t0 = Date.now();
  for (;;) {
    const rc = await client.getTransactionReceipt({ hash }).catch(() => undefined);
    if (rc) return { rc, seenAt: Date.now() };
    if (Date.now() - t0 > STAGE_TIMEOUT_MS) throw new Error(`receipt timeout ${hash}`);
    await sleep(POLL_MS);
  }
}

/** Polls for the first log of `event` at `address` whose indexed args match. */
async function waitLog(
  client: PublicClient,
  address: Address,
  abi: Abi,
  eventName: string,
  args: Record<string, unknown>,
  fromBlock: bigint,
) {
  const event = abi.find((x) => x.type === "event" && x.name === eventName) as AbiEvent;
  const t0 = Date.now();
  let from = fromBlock;
  for (;;) {
    try {
      const head = await client.getBlockNumber({ cacheTime: 0 });
      if (head >= from) {
        // public RPCs are load-balanced; a lagging node can reject a range ending at another node's head
        const logs = await client.getLogs({ address, event, args, fromBlock: from, toBlock: head } as never);
        if (logs.length) return { log: logs[0] as unknown as { transactionHash: Hash; blockNumber: bigint; transactionIndex: number; args: Record<string, unknown> }, seenAt: Date.now() };
        from = head > 3n ? head - 3n : head; // small overlap: some RPCs lag on logs
      }
    } catch {
      /* transient RPC error: retry on the next poll */
    }
    if (Date.now() - t0 > STAGE_TIMEOUT_MS) throw new Error(`${eventName} timeout`);
    await sleep(POLL_MS);
  }
}

export async function runOne(i: number, dir: "up" | "down", ticks: number, withArb: boolean, reactionMs: number): Promise<BenchRow> {
  const r = deployments.reactive();
  const h = deployments.hook();
  const lasnaFrom = await clients.lasna.getBlockNumber();
  const uniFrom = await clients.uni.getBlockNumber();

  const s = await shock({ ticks, dir });
  const row: BenchRow = {
    i,
    dir,
    ticks,
    fromTick: s.fromTick,
    origin: { hash: s.hash, submittedAt: s.submittedAt, sentAt: s.sentAt },
    reactive: {},
    destination: {},
  };
  console.log(`#${i} shock ${dir} ${ticks}t ${EXPLORER.base(s.hash)}`);

  // Stage 1: origin inclusion
  const { rc, seenAt } = await waitReceipt(clients.base, s.hash);
  const bt = await blockTimestampMs(clients.base, rc.blockNumber);
  Object.assign(row.origin, { block: Number(rc.blockNumber), txIndex: rc.transactionIndex, timestamp: bt.s, timestampMs: bt.ms, seenAt });
  row.toTick = await originCanonicalTick();

  // Arbitrageur races the callback as soon as it sees the Base receipt.
  let arbPromise: Promise<ArbRecord[]> | undefined;
  if (withArb) {
    arbPromise = (async () => {
      if (reactionMs) await sleep(reactionMs);
      const recs = await arbOnce(row.toTick);
      return Promise.all(recs.map(settle));
    })().catch((e) => {
      console.error("arb pass failed:", (e as Error).message);
      return [] as ArbRecord[];
    });
  }

  // Stage 2 + 3 in parallel (whichever arrives first is still timestamped correctly)
  const [rx, dx] = await Promise.all([
    waitLog(clients.lasna, r.diamond, reactiveAbi as Abi, "ReferenceForwarded", { originTxHash: s.hash }, lasnaFrom),
    waitLog(clients.uni, h.hook, hookAbi as Abi, "ReferenceUpdated", { originTxHash: s.hash }, uniFrom),
  ]);
  const lt = await blockTimestampMs(clients.lasna, rx.log.blockNumber);
  Object.assign(row.reactive, {
    hash: rx.log.transactionHash,
    block: Number(rx.log.blockNumber),
    txIndex: rx.log.transactionIndex,
    timestamp: lt.s,
    seenAt: rx.seenAt,
    seq: Number(rx.log.args.seq),
    tick: Number(rx.log.args.tick),
  });
  const ut = await blockTimestampMs(clients.uni, dx.log.blockNumber);
  Object.assign(row.destination, {
    hash: dx.log.transactionHash,
    block: Number(dx.log.blockNumber),
    txIndex: dx.log.transactionIndex,
    timestamp: ut.s,
    seenAt: dx.seenAt,
    onchainLoopMs: Number(dx.log.args.loopLatencyMs),
  });

  if (arbPromise) {
    row.arbs = await arbPromise;
    // a second pass after the reference landed: what is left to take, at the surge price
    try {
      const post = await arbOnce(row.toTick);
      row.postArbs = await Promise.all(post.map(settle));
    } catch (e) {
      console.error("post-callback arb pass failed:", (e as Error).message);
    }
  }

  const wall = row.destination.seenAt! - row.origin.seenAt!;
  console.log(
    `   lasna ${EXPLORER.lasna(row.reactive.hash!)}\n   unichain ${EXPLORER.uni(row.destination.hash!)}\n   observed origin->destination ${wall} ms, chain ${ut.s * 1000 - bt.ms} ms`,
  );
  return row;
}

async function main() {
  const n = Number(arg("n", "30"));
  const gapMs = Number(arg("gap-ms", "6000"));
  const withArb = arg("with-arb") === "true";
  const reactionMs = Number(arg("reaction-ms", "0"));
  const label = arg("label", withArb ? "arb" : "latency")!;
  mkdirSync(DATA_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = resolve(DATA_DIR, `bench-${MODE}-${label}-${stamp}.json`);
  const rows: BenchRow[] = [];
  const meta = {
    mode: MODE,
    label,
    startedAt: new Date().toISOString(),
    pollMs: POLL_MS,
    withArb,
    reactionMs,
    deployments: { origin: deployments.origin(), reactive: deployments.reactive(), hook: deployments.hook() },
  };
  for (let i = 0; i < n; i++) {
    // alternate direction so the reference oscillates around its start
    const dir: "up" | "down" = i % 2 === 0 ? "up" : "down";
    const ticks = 80 + Math.floor(Math.random() * 220);
    try {
      rows.push(await runOne(i, dir, ticks, withArb, reactionMs));
    } catch (e) {
      console.error(`#${i} failed:`, (e as Error).message);
      rows.push({ i, dir, ticks, fromTick: 0, origin: { submittedAt: 0, sentAt: 0 }, reactive: {}, destination: {}, error: (e as Error).message });
    }
    writeFileSync(file, JSON.stringify({ meta, rows }, null, 2));
    await sleep(gapMs);
  }
  const latest = resolve(DATA_DIR, `bench-${MODE}-${label}-latest.json`);
  copyFileSync(file, latest);
  console.log(`wrote ${file}`);
  const web = resolve(ROOT, "web/src/data");
  if (MODE === "testnet" && existsSync(web)) copyFileSync(file, resolve(web, `bench-${label}.json`));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
