const STEPS = [
  {
    chain: "Base Sepolia",
    cadence: "200 ms blocks",
    contract: "Uniswap v4 PoolManager",
    detail: "Reference pool pETH/pUSD · static 0.05% fee, no hook",
    out: "emits Swap(id, sender, …, sqrtPriceX96, liquidity, tick, fee)",
  },
  {
    chain: "Reactive Lasna",
    cadence: "~1 s blocks, instant finality",
    contract: "Parallax reactive diamond",
    detail: "Subscribed to Swap with topic1 = reference pool id. react() normalises the tick, applies a 10-tick threshold, derives the origin time in ms from the block number",
    out: "requestCallbackV_1_0 → onReference(seq, tick, origin block, origin ms, origin tx, …)",
  },
  {
    chain: "Unichain Sepolia",
    cadence: "1 s blocks",
    contract: "Parallax hook diamond",
    detail: "Callback proxy → CallbackReceiverFacet checks the proxy and the injected reactive sender, stores the reference",
    out: "beforeSwap: arbitrage toward the reference pays base + surge; other flow pays the base fee",
  },
];

/** The loop as three stations. Stacks vertically on narrow screens. */
export function Mechanism() {
  return (
    <ol className="mech">
      {STEPS.map((s, i) => (
        <li key={s.chain} className="mech-step">
          <div className="mech-top">
            <span className="num mech-n">{String(i + 1).padStart(2, "0")}</span>
            <div>
              <div style={{ fontWeight: 600 }}>{s.chain}</div>
              <div className="eyebrow" style={{ letterSpacing: "0.06em" }}>
                {s.cadence}
              </div>
            </div>
          </div>
          <div className="mech-box">
            <div className="readout-label">{s.contract}</div>
            <p style={{ fontSize: 13.5, margin: "4px 0 10px" }}>{s.detail}</p>
            <div className="num mech-out">{s.out}</div>
          </div>
          {i < STEPS.length - 1 ? <div className="mech-arrow" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}
