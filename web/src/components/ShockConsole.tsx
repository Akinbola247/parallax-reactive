"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPublicClient, http, maxUint256, parseAbi, parseAbiItem, type Address, type Hash, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { deployments } from "@/lib/data";
import { useWallet, BASE_SEPOLIA_ID } from "@/lib/wallet";
import { EXPLORER, bpsBetween, fmtMs, fmtNum, priceAt, short } from "@/lib/format";
import { LoopPlayer } from "./LoopPlayer";

const POOL_SWAP_TEST = "0x8B5bcC363ddE2614281aD875bad385E0A785D3B9" as Address;
const STATE_VIEW_BASE = "0x571291b572ed32ce6751a2cb2486ebee8defb9b4" as Address;
const STATE_VIEW_UNI = "0xc199f1072a74d4e905aba1a84d9a45e2546b6222" as Address;

const erc20 = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
]);
const faucetAbi = parseAbi(["function drip()", "function nextDripAt(address) view returns (uint256)", "error CoolingDown(uint256 availableAt)", "error FaucetEmpty()"]);
const stateView = parseAbi(["function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);
const swapAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }",
  "struct TestSettings { bool takeClaims; bool settleUsingBurn; }",
  "function swap(PoolKey key, SwapParams params, TestSettings testSettings, bytes hookData) payable returns (int256)",
]);
const hookAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function previewFee(PoolKey key, bool zeroForOne) view returns (uint24 fee, int24 gapTicks, bool toward, uint256 decay, int24 poolCanonicalTick)",
]);
const forwarded = parseAbiItem(
  "event ReferenceForwarded(uint64 indexed seq, int24 tick, int24 moveTicks, uint64 originBlock, uint64 originTimestampMs, bytes32 indexed originTxHash)",
);
const updated = parseAbiItem(
  "event ReferenceUpdated(uint64 indexed seq, int24 tick, uint160 originSqrtPriceX96, uint64 originBlock, uint64 originTimestampMs, bytes32 indexed originTxHash, uint64 reactiveBlock, uint64 reactiveTimestamp, uint64 destTimestamp, uint64 loopLatencyMs)",
);

const base = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org", { batch: true }) });
const uni = createPublicClient({ transport: http("https://sepolia.unichain.org", { batch: true }) });
const lasna = createPublicClient({ transport: http("https://lasna-rpc.rnk.dev/") });

type TxStatus = "idle" | "signing" | "pending" | "confirmed" | "failed";
type Tx = { status: TxStatus; hash?: Hash; error?: string };
type Stage = { hash?: string; block?: number; seenAt?: number; chainMs?: number };
type Loop = {
  submittedAt: number;
  hash: Hash;
  origin?: Stage & { timestampMs?: number };
  reactive?: Stage;
  destination?: Stage;
  fromTick: number;
  dir: "up" | "down";
};

const MIN_SQRT = 4295128739n;
const MAX_SQRT = 1461446703485210103287273052203988822378723970342n;
function sqrtPriceAtTick(tick: number): bigint {
  const v = BigInt(Math.floor(Math.pow(1.0001, tick / 2) * 2 ** 48)) * 2n ** 48n;
  return v <= MIN_SQRT ? MIN_SQRT + 1n : v >= MAX_SQRT ? MAX_SQRT - 1n : v;
}
const sortPair = (a: string, b: string) => (BigInt(a) < BigInt(b) ? [a, b] : [b, a]) as [Address, Address];
const errMsg = (e: unknown) => {
  const x = e as { shortMessage?: string; message?: string };
  return (x.shortMessage ?? x.message ?? "failed").split("\n")[0].slice(0, 160);
};
const SIZES = [50, 150, 300];

export function ShockConsole() {
  const w = useWallet();
  const o = deployments.origin!;
  const h = deployments.hook!;
  const faucet = deployments.faucet?.faucet as Address | undefined;
  const originKey = useMemo(() => {
    const [c0, c1] = sortPair(o.pETH, o.pUSD);
    return { currency0: c0, currency1: c1, fee: o.fee, tickSpacing: o.tickSpacing, hooks: "0x0000000000000000000000000000000000000000" as Address };
  }, [o]);
  const uniKeys = useMemo(() => {
    const [c0, c1] = sortPair(h.pETH, h.pUSD);
    const k = (ts: number) => ({ currency0: c0, currency1: c1, fee: 0x800000, tickSpacing: ts, hooks: h.hook as Address });
    return { shielded: k(h.shieldedTickSpacing), control: k(h.controlTickSpacing) };
  }, [h]);

  const [bal, setBal] = useState<{ eth: bigint; peth: bigint; pusd: bigint; allowETH: bigint; allowUSD: bigint; nextDrip: number }>();
  const [refTick, setRefTick] = useState<number>();
  const [dir, setDir] = useState<"up" | "down">();
  const [size, setSize] = useState(150);
  const [faucetTx, setFaucetTx] = useState<Tx>({ status: "idle" });
  const [approveTx, setApproveTx] = useState<Tx>({ status: "idle" });
  const [shockTx, setShockTx] = useState<Tx>({ status: "idle" });
  const [loop, setLoop] = useState<Loop>();
  const [now, setNow] = useState(Date.now());

  const onBase = w.chainId === BASE_SEPOLIA_ID;
  const direction = dir ?? (refTick !== undefined && refTick > 80067 ? "down" : "up");
  const inputToken = (direction === "up" ? o.pUSD : o.pETH) as Address;
  const inputBal = bal ? (direction === "up" ? bal.pusd : bal.peth) : 0n;
  const inputAllow = bal ? (direction === "up" ? bal.allowUSD : bal.allowETH) : 0n;
  const hasTokens = inputBal > (direction === "up" ? 10_000n * 10n ** 18n : 5n * 10n ** 18n);
  const approved = inputAllow > 10n ** 30n;

  const refresh = useCallback(async () => {
    try {
      const slot = await base.readContract({ address: STATE_VIEW_BASE, abi: stateView, functionName: "getSlot0", args: [o.poolId] });
      setRefTick(o.baseIsCurrency0 ? Number(slot[1]) : -Number(slot[1]));
      if (!w.address) return;
      const a = w.address;
      const [eth, peth, pusd, allowETH, allowUSD, nextDrip] = await Promise.all([
        base.getBalance({ address: a }),
        base.readContract({ address: o.pETH as Address, abi: erc20, functionName: "balanceOf", args: [a] }),
        base.readContract({ address: o.pUSD as Address, abi: erc20, functionName: "balanceOf", args: [a] }),
        base.readContract({ address: o.pETH as Address, abi: erc20, functionName: "allowance", args: [a, POOL_SWAP_TEST] }),
        base.readContract({ address: o.pUSD as Address, abi: erc20, functionName: "allowance", args: [a, POOL_SWAP_TEST] }),
        faucet ? base.readContract({ address: faucet, abi: faucetAbi, functionName: "nextDripAt", args: [a] }) : Promise.resolve(0n),
      ]);
      setBal({ eth, peth, pusd, allowETH, allowUSD, nextDrip: Number(nextDrip) });
    } catch {
      /* transient RPC error; next tick retries */
    }
  }, [w.address, o, faucet]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 4000);
    return () => clearInterval(id);
  }, [refresh]);

  // clock for the running timers while a loop is in flight
  const inFlight = loop && !loop.destination?.seenAt;
  useEffect(() => {
    if (!inFlight) return;
    const id = setInterval(() => setNow(Date.now()), 47);
    return () => clearInterval(id);
  }, [inFlight]);

  async function send(set: (t: Tx) => void, fn: () => Promise<Hash>) {
    set({ status: "signing" });
    try {
      const hash = await fn();
      set({ status: "pending", hash });
      const rc = await base.waitForTransactionReceipt({ hash, pollingInterval: 250 });
      set({ status: rc.status === "success" ? "confirmed" : "failed", hash, error: rc.status === "success" ? undefined : "reverted" });
      await refresh();
      return rc;
    } catch (e) {
      set({ status: "failed", error: errMsg(e) });
    }
  }

  const drip = () =>
    send(setFaucetTx, async () => {
      const { request } = await base.simulateContract({ account: w.address!, address: faucet!, abi: faucetAbi, functionName: "drip" });
      return w.client!.writeContract({ ...request, account: w.address!, chain: baseSepolia });
    });

  const approve = () =>
    send(setApproveTx, () =>
      w.client!.writeContract({ address: inputToken, abi: erc20, functionName: "approve", args: [POOL_SWAP_TEST, maxUint256], account: w.address!, chain: baseSepolia }),
    );

  async function fire() {
    if (refTick === undefined) return;
    const up = direction === "up";
    const target = refTick + (up ? size : -size);
    const poolTarget = o.baseIsCurrency0 ? target : -target;
    const zeroForOne = o.baseIsCurrency0 ? !up : up;
    const fromTick = refTick;
    setLoop(undefined);
    setShockTx({ status: "signing" });
    try {
      const { request } = await base.simulateContract({
        account: w.address!,
        address: POOL_SWAP_TEST,
        abi: swapAbi,
        functionName: "swap",
        args: [originKey, { zeroForOne, amountSpecified: -inputBal, sqrtPriceLimitX96: sqrtPriceAtTick(poolTarget) }, { takeClaims: false, settleUsingBurn: false }, "0x"],
      });
      const lasnaFrom = await lasna.getBlockNumber();
      const uniFrom = await uni.getBlockNumber();
      const submittedAt = Date.now();
      const hash = await w.client!.writeContract({ ...request, account: w.address!, chain: baseSepolia });
      setShockTx({ status: "pending", hash });
      const lp: Loop = { submittedAt, hash, fromTick, dir: direction };
      setLoop({ ...lp });
      const rc = await base.waitForTransactionReceipt({ hash, pollingInterval: 150 });
      if (rc.status !== "success") {
        setShockTx({ status: "failed", hash, error: "reverted" });
        return;
      }
      const seen = Date.now();
      const blk = (await base.request({ method: "eth_getBlockByNumber", params: [`0x${rc.blockNumber.toString(16)}`, false] })) as {
        timestamp: Hex;
        timestampMs?: Hex;
      };
      const tsMs = blk.timestampMs ? Number(BigInt(blk.timestampMs)) : Number(BigInt(blk.timestamp)) * 1000;
      lp.origin = { hash, block: Number(rc.blockNumber), seenAt: seen, timestampMs: tsMs, chainMs: 0 };
      setShockTx({ status: "confirmed", hash });
      setLoop({ ...lp });
      refresh();
      trackStages(lp, lasnaFrom - 2n, uniFrom - 2n);
    } catch (e) {
      setShockTx({ status: "failed", error: errMsg(e) });
    }
  }

  async function trackStages(lp: Loop, lasnaFrom: bigint, uniFrom: bigint) {
    const deadline = Date.now() + 120_000;
    let lFrom = lasnaFrom;
    let uFrom = uniFrom;
    while (Date.now() < deadline && !(lp.reactive && lp.destination)) {
      try {
        if (!lp.reactive) {
          const head = await lasna.getBlockNumber({ cacheTime: 0 });
          const logs = await lasna.getLogs({ address: deployments.reactive!.diamond as Address, event: forwarded, args: { originTxHash: lp.hash }, fromBlock: lFrom, toBlock: head });
          if (logs.length) {
            const b = await lasna.getBlock({ blockNumber: logs[0].blockNumber! });
            lp.reactive = { hash: logs[0].transactionHash!, block: Number(logs[0].blockNumber), seenAt: Date.now(), chainMs: Number(b.timestamp) * 1000 - lp.origin!.timestampMs! };
            setLoop({ ...lp });
          } else lFrom = head > 3n ? head - 3n : head;
        }
        if (!lp.destination) {
          const head = await uni.getBlockNumber({ cacheTime: 0 });
          const logs = await uni.getLogs({ address: h.hook as Address, event: updated, args: { originTxHash: lp.hash }, fromBlock: uFrom, toBlock: head });
          if (logs.length) {
            lp.destination = {
              hash: logs[0].transactionHash!,
              block: Number(logs[0].blockNumber),
              seenAt: Date.now(),
              chainMs: Number(logs[0].args.destTimestamp) * 1000 - lp.origin!.timestampMs!,
            };
            setLoop({ ...lp });
          } else uFrom = head > 3n ? head - 3n : head;
        }
      } catch {
        /* lagging node: retry */
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  const since = (t?: number) => (loop?.origin?.seenAt && t ? t - loop.origin.seenAt : undefined);
  const running = loop?.origin?.seenAt ? now - loop.origin.seenAt : undefined;
  const dripReady = bal ? bal.nextDrip === 0 || bal.nextDrip * 1000 <= Date.now() : false;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Station n="01" title="Connect a wallet" state={w.address ? "done" : "todo"}>
        {w.address ? (
          <div className="num" style={{ fontSize: 13 }}>
            Connected {short(w.address, 6)}
          </div>
        ) : (
          <button className="btn primary" onClick={w.connect} disabled={w.connecting}>
            {w.connecting ? "Waiting for wallet…" : w.available ? "Connect wallet" : "No injected wallet detected"}
          </button>
        )}
        {w.error ? <p className="note" style={{ color: "var(--signal-ink)", marginTop: 8 }}>{w.error}</p> : null}
      </Station>

      <Station n="02" title="Switch to Base Sepolia" state={!w.address ? "locked" : onBase ? "done" : "todo"}>
        {w.address && !onBase ? (
          <button className="btn primary" onClick={w.switchToBase}>
            Switch / add Base Sepolia (84532)
          </button>
        ) : (
          <div className="num" style={{ fontSize: 13, color: "var(--ink-2)" }}>
            {onBase ? "Base Sepolia · chain 84532" : "Connect first"}
            {onBase && bal ? ` · ${fmtNum(Number(bal.eth) / 1e18, 5)} ETH for gas` : ""}
          </div>
        )}
      </Station>

      <Station n="03" title="Test tokens" state={!onBase || !w.address ? "locked" : hasTokens ? "done" : "todo"}>
        {onBase && bal ? (
          <div style={{ display: "grid", gap: 10 }}>
            <div className="num" style={{ fontSize: 13 }}>
              {fmtNum(Number(bal.peth) / 1e18, 2)} pETH · {fmtNum(Number(bal.pusd) / 1e18, 0)} pUSD
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <button className="btn" onClick={drip} disabled={!faucet || !dripReady || faucetTx.status === "signing" || faucetTx.status === "pending"}>
                Get 20 pETH + 60,000 pUSD
              </button>
              <TxBadge tx={faucetTx} />
              {!dripReady && bal.nextDrip ? <span className="note">next drip at {new Date(bal.nextDrip * 1000).toLocaleTimeString("en-GB")}</span> : null}
            </div>
          </div>
        ) : (
          <span className="note">Connect on Base Sepolia to see balances.</span>
        )}
      </Station>

      <Station n="04" title="Fire a price shock on the Base reference pool" state={!onBase || !hasTokens ? "locked" : shockTx.status === "confirmed" ? "done" : "todo"}>
        <div style={{ display: "grid", gap: 12 }}>
          <div className="num" style={{ fontSize: 13, color: "var(--ink-2)" }}>
            Reference now {refTick !== undefined ? `${fmtNum(priceAt(refTick), 2)} pUSD` : "—"} · target{" "}
            {refTick !== undefined ? `${fmtNum(priceAt(refTick + (direction === "up" ? size : -size)), 2)} pUSD` : "—"}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <div className="seg" role="group" aria-label="Direction">
              <button aria-pressed={direction === "up"} onClick={() => setDir("up")}>
                Price up
              </button>
              <button aria-pressed={direction === "down"} onClick={() => setDir("down")}>
                Price down
              </button>
            </div>
            <div className="seg" role="group" aria-label="Size">
              {SIZES.map((s) => (
                <button key={s} aria-pressed={size === s} onClick={() => setSize(s)}>
                  {s} bp
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {!approved ? (
              <>
                <button className="btn" onClick={approve} disabled={!onBase || !hasTokens || approveTx.status === "signing" || approveTx.status === "pending"}>
                  Approve {direction === "up" ? "pUSD" : "pETH"} for the swap router
                </button>
                <TxBadge tx={approveTx} />
              </>
            ) : null}
            <button
              className="btn primary"
              onClick={fire}
              disabled={!onBase || !hasTokens || !approved || refTick === undefined || shockTx.status === "signing" || shockTx.status === "pending" || !!inFlight}
            >
              Fire shock ▸
            </button>
            <TxBadge tx={shockTx} explorer={EXPLORER.base} />
          </div>
        </div>
      </Station>

      <Station n="05" title="Watch the loop close" state={!loop ? "locked" : loop.destination ? "done" : "todo"}>
        {loop ? (
          <div style={{ display: "grid", gap: 14 }}>
            <div className="stage-grid" style={{ borderTop: 0 }}>
              <StageCell
                name="Base Sepolia · origin swap"
                state={loop.origin ? "confirmed" : "pending"}
                ms={loop.origin ? 0 : undefined}
                sub={loop.origin ? `included in block ${loop.origin.block?.toLocaleString("en-US")} · ${fmtMs(loop.origin.seenAt! - loop.submittedAt)} ms after you signed` : "waiting for inclusion"}
                hash={loop.hash}
                href={EXPLORER.base}
              />
              <StageCell
                name="Reactive Lasna · react()"
                state={loop.reactive ? "confirmed" : loop.origin ? "pending" : "waiting"}
                ms={loop.reactive ? since(loop.reactive.seenAt) : running}
                sub={loop.reactive ? `ReferenceForwarded · Lasna block ${loop.reactive.block?.toLocaleString("en-US")}` : loop.origin ? "waiting for the reactive transaction" : ""}
                hash={loop.reactive?.hash}
                href={EXPLORER.lasna}
              />
              <StageCell
                name="Unichain Sepolia · callback"
                state={loop.destination ? "confirmed" : loop.origin ? "pending" : "waiting"}
                ms={loop.destination ? since(loop.destination.seenAt) : running}
                sub={loop.destination ? `ReferenceUpdated · on-chain loop ${fmtMs(loop.destination.chainMs)} ms` : loop.origin ? "waiting for the callback" : ""}
                hash={loop.destination?.hash}
                href={EXPLORER.uni}
              />
            </div>
            {loop.destination && loop.reactive && loop.origin ? (
              <LoopPlayer
                title="Your loop · observer clock, replayed in real time"
                loop={{
                  origin: { t: 0, hash: loop.hash, block: loop.origin.block },
                  reactive: { t: since(loop.reactive.seenAt)!, hash: loop.reactive.hash, block: loop.reactive.block },
                  destination: { t: since(loop.destination.seenAt)!, hash: loop.destination.hash, block: loop.destination.block },
                  chain: { reactive: loop.reactive.chainMs!, destination: loop.destination.chainMs! },
                }}
              />
            ) : null}
          </div>
        ) : (
          <span className="note">The three stages appear here as soon as your shock is sent.</span>
        )}
      </Station>

      <Station n="06" title="Shielded vs control, right now" state={loop?.destination ? "done" : "locked"}>
        <Effect keys={uniKeys} active={!!loop?.destination} />
      </Station>
    </div>
  );
}

function Station({ n, title, state, children }: { n: string; title: string; state: "todo" | "done" | "locked"; children: React.ReactNode }) {
  return (
    <section className="panel" style={{ opacity: state === "locked" ? 0.55 : 1 }} aria-label={title}>
      <div className="panel-head">
        <span style={{ display: "inline-flex", gap: 12, alignItems: "baseline" }}>
          <span className="num" style={{ color: "var(--signal-ink)", fontSize: 13 }}>
            {n}
          </span>
          <h3>{title}</h3>
        </span>
        <span className="chip">
          <span className="dot" style={{ background: state === "done" ? "var(--ink)" : state === "todo" ? "var(--signal)" : "var(--rule-strong)" }} />
          {state === "done" ? "done" : state === "todo" ? "next" : "locked"}
        </span>
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function TxBadge({ tx, explorer = EXPLORER.base }: { tx: Tx; explorer?: (h: string) => string }) {
  if (tx.status === "idle") return null;
  const label = { signing: "confirm in wallet…", pending: "pending", confirmed: "confirmed", failed: "failed" }[tx.status];
  return (
    <span className="chip" style={{ borderColor: tx.status === "failed" ? "var(--signal)" : undefined }}>
      <span className={`dot ${tx.status === "pending" || tx.status === "signing" ? "live" : ""}`} style={tx.status === "confirmed" ? { background: "var(--ink)" } : undefined} />
      {label}
      {tx.hash ? (
        <a href={explorer(tx.hash)} target="_blank" rel="noreferrer" style={{ marginLeft: 4 }}>
          {short(tx.hash, 4)} ↗
        </a>
      ) : null}
      {tx.error ? <span style={{ textTransform: "none", letterSpacing: 0, marginLeft: 6 }}>{tx.error}</span> : null}
    </span>
  );
}

function StageCell({ name, state, ms, sub, hash, href }: { name: string; state: "waiting" | "pending" | "confirmed"; ms?: number; sub: string; hash?: string; href: (h: string) => string }) {
  return (
    <div className="stage-cell">
      <div className="readout-label" style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span className={`dot ${state === "pending" ? "live" : ""}`} style={state === "confirmed" ? { background: "var(--ink)" } : undefined} />
        {name}
      </div>
      <div className="readout-value" style={{ color: state === "pending" ? "var(--ink-3)" : "var(--ink)" }}>
        {ms === undefined ? "—" : fmtMs(ms)}
        <span className="readout-unit">ms</span>
      </div>
      <div className="num" style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 6 }}>
        {sub}
      </div>
      {hash ? (
        <a className="num" style={{ fontSize: 12 }} href={href(hash)} target="_blank" rel="noreferrer">
          {short(hash)} ↗
        </a>
      ) : null}
    </div>
  );
}

type Key = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
function Effect({ keys, active }: { keys: { shielded: Key; control: Key }; active: boolean }) {
  const o = deployments.origin!;
  const h = deployments.hook!;
  const [s, setS] = useState<{ ref: number; sh: number; ct: number; feeSh: number; feeCt: number; toward: boolean }>();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!active) return;
    const tick = async () => {
      try {
        const [r, a, b] = await Promise.all([
          base.readContract({ address: STATE_VIEW_BASE, abi: stateView, functionName: "getSlot0", args: [o.poolId] }),
          uni.readContract({ address: STATE_VIEW_UNI, abi: stateView, functionName: "getSlot0", args: [h.shieldedPoolId] }),
          uni.readContract({ address: STATE_VIEW_UNI, abi: stateView, functionName: "getSlot0", args: [h.controlPoolId] }),
        ]);
        const ref = o.baseIsCurrency0 ? Number(r[1]) : -Number(r[1]);
        const sh = h.baseIsCurrency0 ? Number(a[1]) : -Number(a[1]);
        const ct = h.baseIsCurrency0 ? Number(b[1]) : -Number(b[1]);
        const up = ref > sh; // the arbitrage leg pushes the pool toward the reference
        const zeroForOne = h.baseIsCurrency0 ? !up : up;
        const [fs, fc] = await Promise.all([
          uni.readContract({ address: h.hook as Address, abi: hookAbi, functionName: "previewFee", args: [keys.shielded, zeroForOne] }),
          uni.readContract({ address: h.hook as Address, abi: hookAbi, functionName: "previewFee", args: [keys.control, zeroForOne] }),
        ]);
        setS({ ref, sh, ct, feeSh: Number(fs[0]), feeCt: Number(fc[0]), toward: fs[2] });
      } catch {
        /* retry next tick */
      }
    };
    tick();
    timer.current = setInterval(tick, 2000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [active, keys, o, h]);

  if (!active) return <span className="note">Appears once the callback has landed on Unichain.</span>;
  if (!s) return <span className="note">Reading both pools…</span>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="readouts">
        <div>
          <div className="readout-label">Reference · Base</div>
          <div className="readout-value">{fmtNum(priceAt(s.ref), 2)}</div>
        </div>
        <div>
          <div className="readout-label">Shielded pool vs reference</div>
          <div className="readout-value">
            {fmtNum(bpsBetween(s.sh, s.ref), 0)}
            <span className="readout-unit">bp</span>
          </div>
        </div>
        <div>
          <div className="readout-label">Arbitrage fee · shielded</div>
          <div className="readout-value" style={{ color: "var(--signal-ink)" }}>
            {fmtNum(s.feeSh / 10_000, 2)}
            <span className="readout-unit">%</span>
          </div>
        </div>
        <div>
          <div className="readout-label">Arbitrage fee · control</div>
          <div className="readout-value" style={{ color: "var(--steel)" }}>
            {fmtNum(s.feeCt / 10_000, 2)}
            <span className="readout-unit">%</span>
          </div>
        </div>
      </div>
      <p className="note">
        Read live from the hook&apos;s <code className="inline">previewFee</code> every 2 s. An arbitrageur closing the {fmtNum(Math.abs(bpsBetween(s.sh, s.ref)), 0)} bp gap pays{" "}
        {fmtNum(s.feeSh / 10_000, 2)}% on the shielded pool and {fmtNum(s.feeCt / 10_000, 2)}% on the control pool. The surge halves every 20 s
        after the callback, so watch it fall. Shielded pool {fmtNum(priceAt(s.sh), 2)} pUSD · control pool {fmtNum(priceAt(s.ct), 2)} pUSD.
      </p>
    </div>
  );
}
