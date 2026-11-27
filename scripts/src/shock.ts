/**
 * shock: a large swap on the Base Sepolia reference pool. It moves the reference
 * price by a target number of ticks (1 tick ~ 1 bp) using a sqrtPrice limit, so
 * the size of the move is deterministic regardless of pool depth.
 *
 *   npm run shock -- --ticks 150 --dir up
 *   npm run shock -- --random
 */
import { type Hash } from "viem";
import { ADDR, clients, EXPLORER, arg, wallets } from "./config.js";
import { swapRouterAbi } from "./abis.js";
import { originCanonicalTick, originPool, ensureAllowance } from "./pools.js";
import { sqrtPriceAtTick, zeroForOneFor, poolTickFromCanonical } from "./math.js";

export type ShockResult = {
  hash: Hash;
  dir: "up" | "down";
  ticks: number;
  fromTick: number;
  submittedAt: number; // wall clock ms, just before eth_sendRawTransaction
  sentAt: number; // wall clock ms, after the RPC accepted the tx
};

let approved = false;

export async function shock(opts: { ticks: number; dir: "up" | "down" }): Promise<ShockResult> {
  const w = wallets.shock();
  const o = originPool();
  if (!approved) {
    await ensureAllowance(clients.base, w, o.pETH, ADDR.baseSwapRouter);
    await ensureAllowance(clients.base, w, o.pUSD, ADDR.baseSwapRouter);
    approved = true;
  }
  const fromTick = await originCanonicalTick();
  const up = opts.dir === "up";
  const targetCanonical = fromTick + (up ? opts.ticks : -opts.ticks);
  const zeroForOne = zeroForOneFor(up, o.baseIsCurrency0);
  const limit = sqrtPriceAtTick(poolTickFromCanonical(targetCanonical, o.baseIsCurrency0));

  const { request } = await clients.base.simulateContract({
    account: w.account!,
    address: ADDR.baseSwapRouter,
    abi: swapRouterAbi,
    functionName: "swap",
    args: [
      o.key,
      { zeroForOne, amountSpecified: -(10n ** 24n), sqrtPriceLimitX96: limit }, // capped by the limit
      { takeClaims: false, settleUsingBurn: false },
      "0x",
    ],
  });
  const submittedAt = Date.now();
  const hash = await w.writeContract({ ...request, gas: 400_000n });
  const sentAt = Date.now();
  return { hash, dir: opts.dir, ticks: opts.ticks, fromTick, submittedAt, sentAt };
}

async function main() {
  const random = arg("random") === "true";
  const ticks = random ? 60 + Math.floor(Math.random() * 240) : Number(arg("ticks", "150"));
  const dir = (random ? (Math.random() < 0.5 ? "up" : "down") : arg("dir", "up")) as "up" | "down";
  const r = await shock({ ticks, dir });
  const rc = await clients.base.waitForTransactionReceipt({ hash: r.hash, pollingInterval: 100 });
  const after = await originCanonicalTick();
  console.log(`shock ${dir} ${ticks} ticks: ${r.fromTick} -> ${after} (block ${rc.blockNumber}, status ${rc.status})`);
  console.log(EXPLORER.base(r.hash));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
