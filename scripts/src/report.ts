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

  const summary = { generatedAt: new Date().toISOString(), source: inFile.replace(ROOT + "/", ""), meta: bench.meta, latency: a, arbs };
  const webData = resolve(ROOT, "web/public/data");
  mkdirSync(webData, { recursive: true });
  writeFileSync(resolve(webData, "summary.json"), JSON.stringify(summary, null, 2));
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
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
