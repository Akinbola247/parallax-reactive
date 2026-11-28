/**
 * arb-bot: a cross-venue arbitrageur. It watches the reference price on Base
 * Sepolia and races to pull BOTH Unichain pools (shielded and control) to it.
 *
 * For each pool it previews the fee the hook would charge right now, and only
 * trades the profitable part: it pushes the pool to the point where the marginal
 * unit stops paying (pool price x (1 + fee) = reference). Every trade is logged
 * with its P&L valued at the reference price, so the LP loss (LVR) per pool can be
 * compared afterwards.
 *
 *   npm run arb-bot                      # run forever
 *   npm run arb-bot -- --reaction-ms 1500 # model a slower arbitrageur
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { decodeEventLog, type Address, type Hash, type Hex } from "viem";
import { ADDR, DATA_DIR, MODE, EXPLORER, arg, clients, deployments, retry, sleep, wallets } from "./config.js";
import { hookAbi, poolManagerAbi, swapRouterAbi } from "./abis.js";
import { ensureAllowance, originCanonicalTick, slot0, unichainPools, type PoolKey } from "./pools.js";
import { canonical, priceAtCanonicalTick, sqrtPriceAtTick, zeroForOneFor, poolTickFromCanonical } from "./math.js";

export type ArbRecord = {
  pool: "shielded" | "control";
  hash: Hash;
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
  feePaidPips?: number; // from the hook's ShieldDecision event
  baseDelta?: number; // pETH received (+) / paid (-) by the arbitrageur
  quoteDelta?: number; // pUSD received (+) / paid (-)
  pnlQuote?: number; // valued at the reference price
  tickAfter?: number; // canonical pool tick after the trade
};

const MIN_EDGE_TICKS = Number(arg("min-edge", "4"));
let nonce: Promise<number> | undefined;
let approved = false;

/** Serialised local nonce so both pools can be hit in parallel. */
function nextNonce(addr: Address): Promise<number> {
  const base = nonce ?? clients.uni.getTransactionCount({ address: addr, blockTag: "pending" });
  const mine = base.then((n) => n);
  nonce = base.then((n) => n + 1);
  return mine;
}
export function resetNonce() {
  nonce = undefined;
}

/** One arbitrage pass over both pools against the current reference. */
export async function arbOnce(refTick?: number): Promise<ArbRecord[]> {
  const w = wallets.arb();
  const p = unichainPools();
  if (!approved) {
    await ensureAllowance(clients.uni, w, p.pETH, ADDR.uniSwapRouter);
    await ensureAllowance(clients.uni, w, p.pUSD, ADDR.uniSwapRouter);
    approved = true;
  }
  const ref = refTick ?? (await originCanonicalTick());
  const out: ArbRecord[] = [];

  await Promise.all(
    [p.shielded, p.control].map(async (pool) => {
      const s = await slot0(clients.uni, ADDR.uniStateView, pool.id);
      const poolCanon = canonical(s.tick, p.baseIsCurrency0);
      const gap = ref - poolCanon;
      if (Math.abs(gap) <= MIN_EDGE_TICKS) return;
      const up = gap > 0; // buy pETH on Unichain if it is cheaper than on Base
      const zeroForOne = zeroForOneFor(up, p.baseIsCurrency0);
      const [fee] = await clients.uni.readContract({
        address: p.hook,
        abi: hookAbi,
        functionName: "previewFee",
        args: [pool.key, zeroForOne],
      });
      const feeTicks = Math.ceil(Number(fee) / 100);
      const target = up ? ref - feeTicks : ref + feeTicks;
      const edge = up ? target - poolCanon : poolCanon - target;
      if (edge <= MIN_EDGE_TICKS) return;

      const decidedAt = Date.now();
      const hash = await w.writeContract({
        address: ADDR.uniSwapRouter,
        abi: swapRouterAbi,
        functionName: "swap",
        args: [
          pool.key as PoolKey,
          {
            zeroForOne,
            amountSpecified: -(10n ** 24n),
            sqrtPriceLimitX96: sqrtPriceAtTick(poolTickFromCanonical(target, p.baseIsCurrency0)),
          },
          { takeClaims: false, settleUsingBurn: false },
          "0x",
        ],
        gas: 450_000n,
        nonce: await nextNonce(w.account!.address),
        chain: w.chain,
        account: w.account!,
      });
      out.push({
        pool: pool.label,
        hash,
        decidedAt,
        sentAt: Date.now(),
        refTick: ref,
        poolTickBefore: poolCanon,
        gapTicks: gap,
        previewFeePips: Number(fee),
        targetTick: target,
      });
    }),
  );
  return out;
}

/** Fills in receipt data and P&L valued at the reference price. */
export async function settle(r: ArbRecord): Promise<ArbRecord> {
  const p = unichainPools();
  const rc = await clients.uni.waitForTransactionReceipt({ hash: r.hash, pollingInterval: 150 });
  const block = await retry(() => clients.uni.getBlock({ blockNumber: rc.blockNumber }));
  r.block = Number(rc.blockNumber);
  r.txIndex = rc.transactionIndex;
  r.timestamp = Number(block.timestamp);
  r.status = rc.status;
  for (const log of rc.logs) {
    try {
      if (log.address.toLowerCase() === deployments.hook().poolManager.toLowerCase()) {
        const ev = decodeEventLog({ abi: poolManagerAbi, data: log.data as Hex, topics: log.topics as [Hex, ...Hex[]] });
        if (ev.eventName === "Swap") {
          const a0 = Number(ev.args.amount0) / 1e18;
          const a1 = Number(ev.args.amount1) / 1e18;
          // PoolManager deltas are from the swapper's perspective (+ = received)
          r.baseDelta = p.baseIsCurrency0 ? a0 : a1;
          r.quoteDelta = p.baseIsCurrency0 ? a1 : a0;
          r.pnlQuote = r.quoteDelta + r.baseDelta * priceAtCanonicalTick(r.refTick);
          r.tickAfter = canonical(Number(ev.args.tick), p.baseIsCurrency0);
        }
      } else if (log.address.toLowerCase() === p.hook.toLowerCase()) {
        const ev = decodeEventLog({ abi: hookAbi, data: log.data as Hex, topics: log.topics as [Hex, ...Hex[]] });
        if (ev.eventName === "ShieldDecision") r.feePaidPips = Number(ev.args.fee);
      }
    } catch {
      /* unrelated log */
    }
  }
  return r;
}

async function main() {
  const reactionMs = Number(arg("reaction-ms", "0"));
  const outFile = resolve(DATA_DIR, `arb-${MODE}.jsonl`);
  mkdirSync(DATA_DIR, { recursive: true });
  let lastRef = await originCanonicalTick();
  console.log(`arb-bot: reference tick ${lastRef}, reaction delay ${reactionMs} ms, logging to ${outFile}`);
  for (;;) {
    try {
      const ref = await originCanonicalTick();
      if (ref !== lastRef) {
        lastRef = ref;
        if (reactionMs) await sleep(reactionMs);
        const recs = await arbOnce(ref);
        for (const r of recs) {
          settle(r)
            .then((s) => {
              appendFileSync(outFile, JSON.stringify(s) + "\n");
              console.log(
                `${s.pool.padEnd(8)} gap ${String(s.gapTicks).padStart(5)}t fee ${String(s.feePaidPips).padStart(6)}pips pnl ${s.pnlQuote?.toFixed(2)} pUSD ${EXPLORER.uni(s.hash)}`,
              );
            })
            .catch((e) => console.error("settle failed", e.shortMessage ?? e));
        }
      }
    } catch (e) {
      console.error((e as { shortMessage?: string }).shortMessage ?? e);
      resetNonce();
    }
    await sleep(100);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
