export const priceAt = (canonicalTick: number) => Math.pow(1.0001, canonicalTick);
export const bpsBetween = (a: number, b: number) => (Math.pow(1.0001, a - b) - 1) * 10_000;

export function fmtNum(x: number | undefined, d = 2) {
  if (x === undefined || !Number.isFinite(x)) return "—";
  return x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
export function fmtInt(x: number | undefined) {
  if (x === undefined || !Number.isFinite(x)) return "—";
  return Math.round(x).toLocaleString("en-US");
}
export function fmtMs(x: number | undefined) {
  if (x === undefined || !Number.isFinite(x)) return "—";
  return Math.round(x).toLocaleString("en-US");
}
export function fmtPct(pips: number | undefined, d = 2) {
  if (pips === undefined || !Number.isFinite(pips)) return "—";
  return (pips / 10_000).toFixed(d);
}
export const short = (h?: string, n = 6) => (h ? `${h.slice(0, n + 2)}…${h.slice(-4)}` : "—");

export function percentile(xs: number[], p: number) {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return NaN;
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

export const EXPLORER = {
  base: (t: string) => `https://sepolia.basescan.org/tx/${t}`,
  lasna: (t: string) => `https://lasna.reactscan.net/tx/${t}`,
  uni: (t: string) => `https://sepolia.uniscan.xyz/tx/${t}`,
  baseAddr: (a: string) => `https://sepolia.basescan.org/address/${a}`,
  lasnaAddr: (a: string) => `https://lasna.reactscan.net/address/${a}`,
  uniAddr: (a: string) => `https://sepolia.uniscan.xyz/address/${a}`,
};
