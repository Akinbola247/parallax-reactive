import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, "../..");
export const DATA_DIR = resolve(ROOT, "data");

/** Minimal .env loader (no dependency). Keys are never logged. */
function loadEnv() {
  const p = resolve(ROOT, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
loadEnv();

export type NetworkMode = "testnet" | "fork";
export const MODE: NetworkMode = (process.env.PARALLAX_NETWORK as NetworkMode) ?? "testnet";

export const baseSepolia = defineChain({
  id: 84532,
  name: "Base Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://sepolia.base.org"] } },
  blockExplorers: { default: { name: "Basescan", url: "https://sepolia.basescan.org" } },
});
export const unichainSepolia = defineChain({
  id: 1301,
  name: "Unichain Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://sepolia.unichain.org"] } },
  blockExplorers: { default: { name: "Uniscan", url: "https://sepolia.uniscan.xyz" } },
});
export const lasna = defineChain({
  id: 5318007,
  name: "Reactive Lasna",
  nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
  blockExplorers: { default: { name: "Reactscan", url: "https://lasna.reactscan.net" } },
});

const rpc = {
  base: process.env.BASE_RPC ?? (MODE === "fork" ? "http://127.0.0.1:18545" : "https://sepolia.base.org"),
  uni: process.env.UNI_RPC ?? (MODE === "fork" ? "http://127.0.0.1:18546" : "https://sepolia.unichain.org"),
  lasna: process.env.LASNA_RPC ?? (MODE === "fork" ? "http://127.0.0.1:18547" : "https://lasna-rpc.rnk.dev/"),
};
export const RPC = rpc;

const transport = (url: string) => http(url, { retryCount: 3, retryDelay: 150, timeout: 15_000 });

export const clients = {
  base: createPublicClient({ chain: baseSepolia, transport: transport(rpc.base) }) as PublicClient,
  uni: createPublicClient({ chain: unichainSepolia, transport: transport(rpc.uni) }) as PublicClient,
  lasna: createPublicClient({ chain: lasna, transport: transport(rpc.lasna) }) as PublicClient,
};

export function wallet(chain: Chain, url: string, pkEnv: "DEPLOYER_PK" | "SHOCK_PK" | "ARB_PK") {
  const pk = process.env[pkEnv];
  if (!pk) throw new Error(`${pkEnv} missing (put it in ${ROOT}/.env)`);
  const account = privateKeyToAccount(pk as Hex);
  return createWalletClient({ account, chain, transport: transport(url) });
}
export const wallets = {
  shock: () => wallet(baseSepolia, rpc.base, "SHOCK_PK"),
  arb: () => wallet(unichainSepolia, rpc.uni, "ARB_PK"),
  deployerBase: () => wallet(baseSepolia, rpc.base, "DEPLOYER_PK"),
  deployerUni: () => wallet(unichainSepolia, rpc.uni, "DEPLOYER_PK"),
  deployerLasna: () => wallet(lasna, rpc.lasna, "DEPLOYER_PK"),
};

// ------------------------------------------------------------------ deployments

type OriginDeployment = {
  chainId: number;
  poolManager: Address;
  pETH: Address;
  pUSD: Address;
  poolId: Hex;
  baseIsCurrency0: boolean;
  fee: number;
  tickSpacing: number;
  deployBlock: number;
};
type ReactiveDeployment = {
  chainId: number;
  diamond: Address;
  reactFacet: Address;
  reactiveConfigFacet: Address;
  deployBlock: number;
};
type HookDeployment = {
  chainId: number;
  poolManager: Address;
  callbackProxy: Address;
  pETH: Address;
  pUSD: Address;
  hook: Address;
  shieldedPoolId: Hex;
  controlPoolId: Hex;
  shieldedTickSpacing: number;
  controlTickSpacing: number;
  baseIsCurrency0: boolean;
  deployBlock: number;
};

function readJson<T>(name: string): T {
  const p = resolve(ROOT, "contracts/deployments", `${name}.json`);
  return JSON.parse(readFileSync(p, "utf8")) as T;
}

const names =
  (process.env.PARALLAX_DEPLOYMENTS ?? MODE) === "fork"
    ? { origin: "fork-base", reactive: "fork-lasna", hook: "fork-unichain" }
    : { origin: "base-sepolia", reactive: "lasna", hook: "unichain-sepolia" };

export const deployments = {
  origin: () => readJson<OriginDeployment>(names.origin),
  reactive: () => readJson<ReactiveDeployment>(names.reactive),
  hook: () => readJson<HookDeployment>(names.hook),
};

// ------------------------------------------------------------------ constants

export const ADDR = {
  baseSwapRouter: "0x8B5bcC363ddE2614281aD875bad385E0A785D3B9" as Address, // PoolSwapTest
  baseStateView: "0x571291b572ed32ce6751a2cb2486ebee8defb9b4" as Address,
  uniSwapRouter: "0x9140a78c1A137c7fF1c151EC8231272aF78a99A4" as Address, // PoolSwapTest
  uniStateView: "0xc199f1072a74d4e905aba1a84d9a45e2546b6222" as Address,
  system: "0x8888888888888888888888888888888888888888" as Address,
  uniCallbackProxy: "0x775c9B990ADe401060B78D0e98684eEf8d2466C1" as Address,
};

export const EXPLORER = {
  base: (tx: string) => `https://sepolia.basescan.org/tx/${tx}`,
  lasna: (tx: string) => `https://lasna.reactscan.net/tx/${tx}`,
  uni: (tx: string) => `https://sepolia.uniscan.xyz/tx/${tx}`,
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) return process.argv[i + 1];
  if (i >= 0) return "true";
  return fallback;
}

/** Retries reads against load-balanced public RPCs whose nodes can lag the head. */
export async function retry<T>(fn: () => Promise<T>, tries = 30, delayMs = 250): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await sleep(delayMs);
    }
  }
  throw last;
}
