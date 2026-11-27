import { maxUint256, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { ADDR, clients, deployments } from "./config.js";
import { erc20Abi, stateViewAbi } from "./abis.js";
import { canonical } from "./math.js";

export type PoolKey = {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
};

const DYNAMIC_FEE_FLAG = 0x800000;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

function sortPair(a: Address, b: Address): [Address, Address] {
  return BigInt(a) < BigInt(b) ? [a, b] : [b, a];
}

export function originPool() {
  const o = deployments.origin();
  const [c0, c1] = sortPair(o.pETH, o.pUSD);
  const key: PoolKey = { currency0: c0, currency1: c1, fee: o.fee, tickSpacing: o.tickSpacing, hooks: ZERO };
  return { key, id: o.poolId, baseIsCurrency0: o.baseIsCurrency0, pETH: o.pETH, pUSD: o.pUSD };
}

export function unichainPools() {
  const h = deployments.hook();
  const [c0, c1] = sortPair(h.pETH, h.pUSD);
  const mk = (ts: number): PoolKey => ({ currency0: c0, currency1: c1, fee: DYNAMIC_FEE_FLAG, tickSpacing: ts, hooks: h.hook });
  return {
    hook: h.hook,
    baseIsCurrency0: h.baseIsCurrency0,
    pETH: h.pETH,
    pUSD: h.pUSD,
    shielded: { key: mk(h.shieldedTickSpacing), id: h.shieldedPoolId, label: "shielded" as const },
    control: { key: mk(h.controlTickSpacing), id: h.controlPoolId, label: "control" as const },
  };
}

export async function slot0(client: PublicClient, stateView: Address, id: Hex) {
  const [sqrtPriceX96, tick, , lpFee] = await client.readContract({
    address: stateView,
    abi: stateViewAbi,
    functionName: "getSlot0",
    args: [id],
  });
  return { sqrtPriceX96, tick: Number(tick), lpFee: Number(lpFee) };
}

export async function originCanonicalTick() {
  const o = originPool();
  const s = await slot0(clients.base, ADDR.baseStateView, o.id);
  return canonical(s.tick, o.baseIsCurrency0);
}

export async function ensureAllowance(
  client: PublicClient,
  w: WalletClient,
  token: Address,
  spender: Address,
) {
  const owner = w.account!.address;
  const current = await client.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [owner, spender] });
  if (current > 10n ** 30n) return;
  const hash = await w.writeContract({
    address: token,
    abi: erc20Abi,
    functionName: "approve",
    args: [spender, maxUint256],
    chain: w.chain,
    account: w.account!,
  });
  await client.waitForTransactionReceipt({ hash });
}
