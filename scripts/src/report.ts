/**
 * report: turns bench JSON into latency statistics (p50 / p95 / max per stage),
 * an arbitrage-window analysis, and LP P&L for the shielded vs control pool.
 * Writes LATENCY.md (repo root) and web/public/data/summary.json.
 *
 *   npm run report -- --in ../data/bench-testnet-latency-latest.json [--arb ../data/bench-testnet-arb-latest.json]
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, arg } from "./config.js";
import { percentile } from "./math.js";
import type { BenchRow } from "./bench.js";

type Stat = { n: number; p50: number; p95: number; max: number; min: number; mean: number };
function stat(xs: number[]): Stat {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  return { n: s.length, p50: percentile(s, 50), p95: percentile(s, 95), max: s[s.length - 1], min: s[0], mean: Math.round(mean) };
}

export function analyse(rows: BenchRow[]) {
  const ok = rows.filter((r) => !r.error && r.destination.seenAt && r.reactive.seenAt && r.origin.seenAt);
  const per = ok.map((r) => {
    const o = r.origin, x = r.reactive, d = r.destination;
    return {
      i: r.i,
      // observer clock (same machine, POLL_MS resolution)
      submitToOriginSeen: o.seenAt! - o.submittedAt,
      originToReactiveSeen: x.seenAt! - o.seenAt!,
      reactiveToDestSeen: d.seenAt! - x.seenAt!,
      originToDestSeen: d.seenAt! - o.seenAt!,
      submitToDestSeen: d.seenAt! - o.submittedAt,
      // chain clock (Base ms; Lasna/Unichain 1 s resolution)
      originToReactiveChain: x.timestamp! * 1000 - o.timestampMs!,
      reactiveToDestChain: (d.timestamp! - x.timestamp!) * 1000,
      originToDestChain: d.timestamp! * 1000 - o.timestampMs!,
      lasnaBlocks: undefined as number | undefined,
    };
  });
  const keys = [
    "submitToOriginSeen",
    "originToReactiveSeen",
    "reactiveToDestSeen",
    "originToDestSeen",
    "submitToDestSeen",
    "originToReactiveChain",
    "reactiveToDestChain",
    "originToDestChain",
  ] as const;
  const stats = Object.fromEntries(keys.map((k) => [k, stat(per.map((p) => p[k]))])) as Record<(typeof keys)[number], Stat>;
  return { n: rows.length, completed: ok.length, failed: rows.length - ok.length, per, stats };
}

export function analyseArbs(rows: BenchRow[]) {
  const out = {
    racedBeforeCallback: { shielded: 0, control: 0 },
    racedAfterCallback: { shielded: 0, control: 0 },
    pnl: { shielded: 0, control: 0 }, // arbitrageur profit = LP loss vs rebalancing, in pUSD
    feesPaidPips: { shielded: [] as number[], control: [] as number[] },
    trades: [] as unknown[],
  };
  for (const r of rows) {
    for (const a of [...(r.arbs ?? []), ...(r.postArbs ?? [])]) {
      if (a.status !== "success") continue;
      const before =
        a.block! < r.destination.block! || (a.block === r.destination.block && a.txIndex! < r.destination.txIndex!);
      (before ? out.racedBeforeCallback : out.racedAfterCallback)[a.pool]++;
      out.pnl[a.pool] += a.pnlQuote ?? 0;
      out.feesPaidPips[a.pool].push(a.feePaidPips ?? 0);
      out.trades.push({ shock: r.i, pool: a.pool, before, gap: a.gapTicks, fee: a.feePaidPips, pnl: a.pnlQuote, hash: a.hash });
    }
  }
  return out;
}

const ms = (x: number) => (Number.isFinite(x) ? `${Math.round(x).toLocaleString("en-US")}` : "n/a");

function table(stats: Record<string, Stat>, rows: [string, string][]) {
  let t = "| Stage | n | p50 (ms) | p95 (ms) | max (ms) | min (ms) |\n|---|---:|---:|---:|---:|---:|\n";
  for (const [k, label] of rows) {
    const s = stats[k];
    t += `| ${label} | ${s.n} | ${ms(s.p50)} | ${ms(s.p95)} | ${ms(s.max)} | ${ms(s.min)} |\n`;
  }
  return t;
}

async function main() {
  const inFile = resolve(process.cwd(), arg("in", resolve(ROOT, "data/bench-testnet-latency-latest.json"))!);
  const bench = JSON.parse(readFileSync(inFile, "utf8")) as { meta: Record<string, unknown>; rows: BenchRow[] };
  const a = analyse(bench.rows);
  const arbFile = arg("arb");
  const arbBench = arbFile ? (JSON.parse(readFileSync(resolve(process.cwd(), arbFile), "utf8")) as { meta: Record<string, unknown>; rows: BenchRow[] }) : undefined;
  const arbs = arbBench ? analyseArbs(arbBench.rows) : undefined;
  const slowFile = arg("arb-slow");
  const slowBench = slowFile ? (JSON.parse(readFileSync(resolve(process.cwd(), slowFile), "utf8")) as { meta: Record<string, unknown>; rows: BenchRow[] }) : undefined;
  const slow = slowBench ? analyseArbs(slowBench.rows) : undefined;

  const summary = { generatedAt: new Date().toISOString(), source: inFile.replace(ROOT + "/", ""), meta: bench.meta, latency: a, arbs };
  writeFileSync(resolve(ROOT, "data/summary.json"), JSON.stringify(summary, null, 2));

  const observerRows: [string, string][] = [
    ["submitToOriginSeen", "Shock sent → Base receipt seen"],
    ["originToReactiveSeen", "Base receipt seen → Lasna `ReferenceForwarded` seen"],
    ["reactiveToDestSeen", "Lasna log seen → Unichain `ReferenceUpdated` seen"],
    ["originToDestSeen", "**Full loop: Base receipt seen → Unichain callback seen**"],
    ["submitToDestSeen", "Shock sent → Unichain callback seen"],
  ];
  const chainRows: [string, string][] = [
    ["originToReactiveChain", "Base block time (ms) → Lasna block time"],
    ["reactiveToDestChain", "Lasna block time → Unichain block time"],
    ["originToDestChain", "**Full loop: Base block time → Unichain block time**"],
  ];
  console.log(table(a.stats, observerRows));
  console.log(table(a.stats, chainRows));
  if (arbs) console.log(JSON.stringify({ ...arbs, trades: undefined }, null, 2));
  writeFileSync(resolve(ROOT, "data/latency-tables.md"), `## Observer clock\n\n${table(a.stats, observerRows)}\n## Chain clock\n\n${table(a.stats, chainRows)}`);
  writeFileSync(resolve(ROOT, "LATENCY.md"), latencyMd(bench, a, observerRows, chainRows, arbBench, arbs, slowBench, slow));
  console.log("wrote LATENCY.md");
}

const tx = {
  base: (h?: string) => (h ? `[${h.slice(0, 10)}…](https://sepolia.basescan.org/tx/${h})` : "n/a"),
  lasna: (h?: string) => (h ? `[${h.slice(0, 10)}…](https://lasna.reactscan.net/tx/${h})` : "n/a"),
  uni: (h?: string) => (h ? `[${h.slice(0, 10)}…](https://sepolia.uniscan.xyz/tx/${h})` : "n/a"),
};

function latencyMd(
  bench: { meta: Record<string, unknown>; rows: BenchRow[] },
  a: ReturnType<typeof analyse>,
  observerRows: [string, string][],
  chainRows: [string, string][],
  arbBench?: { meta: Record<string, unknown>; rows: BenchRow[] },
  arbs?: ReturnType<typeof analyseArbs>,
  slowBench?: { meta: Record<string, unknown>; rows: BenchRow[] },
  slow?: ReturnType<typeof analyseArbs>,
) {
  const s = a.stats;
  const ok = bench.rows.filter((r) => !r.error && r.destination.hash);
  const sample = ok.slice(0, 10);
  let md = `# Latency: Base Sepolia → Reactive Lasna → Unichain Sepolia\n\n`;
  md += `> **Answer to the submission question.** We closed **${a.completed} loops** on testnet (${String(bench.meta.startedAt).slice(0, 10)}). In each one, a swap on Base Sepolia triggered \`react()\` on Reactive Lasna, which triggered the Parallax callback on Unichain Sepolia. **On-chain, from the Base block time of the swap (ms) to the Unichain block time of the callback (s), the full loop took p50 ${ms(s.originToDestChain.p50)} ms, p95 ${ms(s.originToDestChain.p95)} ms, max ${ms(s.originToDestChain.max)} ms**, quantised to Unichain's 1 s timestamps. We also measured it with an off-chain watcher on one machine, polling all three chains every ${bench.meta.pollMs} ms over public RPC. The watcher saw the Unichain \`ReferenceUpdated\` log p50 ${ms(s.originToDestSeen.p50)} ms (p95 ${ms(s.originToDestSeen.p95)} ms) after it saw the Base receipt. Lasna's \`react()\` log was visible p50 ${ms(s.originToReactiveSeen.p50)} ms after the Base receipt. The gap between the two clocks is the time public RPC nodes take to serve new blocks and logs.\n\n`;
  md += `Raw data: \`${"data/" + "bench-testnet-latency-latest.json"}\` (${a.n} rows, ${a.failed} failed or timed out). Regenerate with \`npm run report\`.\n\n`;
  md += `## What is measured\n\nEach shock is a swap on the Base Sepolia reference pool that moves the price by 80 to 300 ticks (0.8% to 3%), alternating direction. That is always above the reactive contract's 10-tick threshold, so every shock should close a loop. For each shock, \`scripts/src/bench.ts\` records:\n\n`;
  md += `| Stage | Identified by | Chain clock | Observer clock |\n|---|---|---|---|\n`;
  md += `| Origin | shock tx hash | Base block \`timestampMs\` (200 ms blocks, ms resolution) | first poll that returns the receipt |\n`;
  md += `| Reactive | \`ReferenceForwarded\` log on the Lasna reactive diamond, \`originTxHash\` indexed | Lasna block timestamp (1 s resolution) | first poll that returns the log |\n`;
  md += `| Destination | \`ReferenceUpdated\` log on the Unichain hook, \`originTxHash\` indexed | Unichain block timestamp (1 s resolution) | first poll that returns the log |\n\n`;
  md += `The **observer clock** is the headline because all three readings come from one process on one machine, so clock skew between chains cannot distort it. Its error is bounded by the polling interval (${bench.meta.pollMs} ms) plus RPC response time, and it adds roughly equal delay at both ends of a span. The **chain clock** is fully on-chain and reproducible from the explorers, but Lasna and Unichain report whole seconds, so it is quantised to 1 s.\n\n`;
  md += `The hook also writes its own coarse figure on-chain: \`loopLatencyMs = Unichain block.timestamp × 1000 − originTimestampMs\` in \`ReferenceUpdated\`. \`originTimestampMs\` is computed on Lasna from the Base block number (200 ms cadence, anchored at deploy) because a Reactive \`LogRecord\` has no timestamp field.\n\n`;
  md += `## Results (observer clock)\n\n${table(s, observerRows)}\n## Results (chain clock)\n\n${table(s, chainRows)}\n`;
  md += `## Sample loops\n\n| # | Base Sepolia: origin swap | Lasna: react() | Unichain Sepolia: callback | observed loop (ms) |\n|---|---|---|---|---:|\n`;
  for (const r of sample) {
    md += `| ${r.i} | ${tx.base(r.origin.hash)} | ${tx.lasna(r.reactive.hash)} | ${tx.uni(r.destination.hash)} | ${ms(r.destination.seenAt! - r.origin.seenAt!)} |\n`;
  }
  md += `\nThe full list (with block numbers and both clocks) is in the raw JSON.\n\n`;
  const arbTable = (x: ReturnType<typeof analyseArbs>) => {
    let t = `| Pool | arb trades landing before the callback | after the callback | arbitrageur profit = LP loss vs reference (pUSD) |\n|---|---:|---:|---:|\n`;
    for (const p of ["shielded", "control"] as const) t += `| ${p} | ${x.racedBeforeCallback[p]} | ${x.racedAfterCallback[p]} | ${x.pnl[p].toFixed(2)} |\n`;
    return t;
  };
  if (arbs && arbBench) {
    md += `## What the shield did to a real arbitrageur\n\nTwo more runs fired shocks while \`arb-bot\` raced both Unichain pools. The bot watches Base over public RPC, previews the hook's fee, and sends a swap that takes only the profitable part of the gap. After the callback lands, a second pass takes whatever is still profitable at the surge price. Profit is valued at the Base reference price, so the arbitrageur's profit is exactly the LPs' loss against rebalancing (LVR) on those trades.\n\n`;
    md += `### Run A: bot reacts as soon as it sees the Base receipt (${arbBench.rows.length} shocks)\n\n${arbTable(arbs)}\n`;
    if (slow && slowBench) md += `### Run B: bot reacts 3 s after the Base receipt (${slowBench.rows.length} shocks)\n\n${arbTable(slow)}\n`;
    md += `In run A, the bot's swaps were priced before the callback (it previewed the base fee) but landed after it, so on the shielded pool they paid the surge. The shielded arbitrageur therefore *lost* money, which the LPs gained, while the control pool's LPs lost to the same trades. The window in which an arbitrageur could still trade at the old reference was never hit in these runs: our bot, reading public RPC, was slower than the Reactive loop. A searcher with a direct sequencer feed and co-located infrastructure would be faster. For that searcher the window is roughly the on-chain loop time above (Base block → Unichain block), minus their own reaction and inclusion time. Shortening the loop on the Reactive side shrinks it directly.\n\n`;
  }
  md += `## Caveats\n\n- Lasna block timestamps trail Base's clock: the Lasna block holding \`react()\` often carries a timestamp earlier than the Base block of the swap that triggered it. That is why the Base → Lasna chain-clock row is negative. We do not quote a Lasna-only chain-clock split; per-hop figures use the observer clock.\n- Public RPC endpoints (sepolia.base.org, sepolia.unichain.org, lasna-rpc.rnk.dev) add response time to the observer clock.\n- Lasna and Unichain timestamps are whole seconds, so chain-clock values are multiples of about 1,000 ms, offset by Base's millisecond origin.\n- Polling at ${bench.meta.pollMs} ms means each observed time is late by 0 to ${bench.meta.pollMs} ms plus RPC latency.\n`;
  return md;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
