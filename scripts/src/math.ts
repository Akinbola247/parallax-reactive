/** Price helpers. A canonical tick is the tick of pETH quoted in pUSD. */

export const Q96 = 2n ** 96n;
export const MIN_SQRT_PRICE = 4295128739n;
export const MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342n;

export function sqrtPriceAtTick(tick: number): bigint {
  // float is fine for price limits (never used for settlement maths)
  const s = Math.pow(1.0001, tick / 2);
  const v = BigInt(Math.floor(s * 2 ** 48)) * 2n ** 48n;
  if (v <= MIN_SQRT_PRICE) return MIN_SQRT_PRICE + 1n;
  if (v >= MAX_SQRT_PRICE) return MAX_SQRT_PRICE - 1n;
  return v;
}

export const canonical = (poolTick: number, baseIsCurrency0: boolean) => (baseIsCurrency0 ? poolTick : -poolTick);
export const poolTickFromCanonical = canonical; // the map is its own inverse

/** pUSD per pETH at a canonical tick (18/18 decimals). */
export const priceAtCanonicalTick = (t: number) => Math.pow(1.0001, t);

/** Direction (zeroForOne) that pushes the canonical price up/down. */
export function zeroForOneFor(up: boolean, baseIsCurrency0: boolean): boolean {
  // zeroForOne lowers the pool tick; if base is currency0 that lowers the canonical price
  return baseIsCurrency0 ? !up : up;
}

export const fmt = (x: number, d = 2) => x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}
