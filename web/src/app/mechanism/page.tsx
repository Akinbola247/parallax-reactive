import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Mechanism } from "@/components/Mechanism";
import { FeeCurve } from "@/components/FeeCurve";
import { DiamondDiagram } from "@/components/DiamondDiagram";

export const metadata: Metadata = { title: "Mechanism" };

export default function MechanismPage() {
  return (
    <>
      <PageHead index="04" kicker="Mechanism" title={<>One event, <em>three chains</em>, one fee</>}>
        <p>
          Parallax has two on-chain halves, both EIP-2535 diamonds. The reactive diamond on Lasna turns Base Sepolia swaps into callbacks. The
          hook diamond on Unichain Sepolia turns callbacks into a fee that follows the cross-chain gap.
        </p>
      </PageHead>
      <div className="wrap page-body" style={{ display: "grid", gap: 48 }}>
        <Mechanism />

        <div className="grid-2">
          <div className="prose">
            <h2 style={{ marginTop: 0 }}>Who pays the surge</h2>
            <p>
              Prices are compared as <b>canonical ticks</b>: the tick of pETH quoted in pUSD, whichever token sorts first on either chain. One
              tick is about one basis point. In <code className="inline">beforeSwap</code> the hook reads the pool tick from the PoolManager and
              the direction from <code className="inline">zeroForOne</code>:
            </p>
            <ul>
              <li>A swap that moves the pool <b>toward</b> the reference is the arbitrage leg. It pays base + gap × capture × decay.</li>
              <li>A swap that moves the pool away from the reference, or any swap inside a 5-tick deadband, pays the base fee.</li>
              <li>The control pool records the same decision but always charges the base fee.</li>
            </ul>
            <p>
              The fee goes back to the PoolManager as <code className="inline">fee | OVERRIDE_FEE_FLAG</code>, so it applies only to that swap.
              Pools without a dynamic fee are rejected in <code className="inline">afterInitialize</code>.
            </p>
            <p>
              Decay is <code className="inline">2^(−t / 20 s)</code>, where t is time since the callback landed, read from Unichain&apos;s{" "}
              <code className="inline">block.timestamp</code>. It never depends on block counts or on clocks agreeing across chains. As the fee falls,
              arbitrageurs effectively bid for the right to rebalance, and LPs collect most of the gap as fees.
            </p>
          </div>
          <div className="panel panel-body">
            <FeeCurve />
          </div>
        </div>

        <div>
          <h2 style={{ marginBottom: 14 }}>Diamonds on both chains</h2>
          <DiamondDiagram />
        </div>

        <div className="grid-2 prose">
          <div>
            <h3 style={{ marginTop: 0 }}>Reactive diamond (Lasna)</h3>
            <ul>
              <li>
                The initializer subscribes the diamond to <code className="inline">Swap</code> on the Base Sepolia PoolManager, with{" "}
                <code className="inline">topic1 = poolId</code>.
              </li>
              <li>
                <code className="inline">ReactFacet.react()</code> runs behind <code className="inline">delegatecall</code>. Reactive Omni runs{" "}
                <code className="inline">react()</code> as an ordinary transaction on the contract&apos;s own state, so facets work as on any EVM
                chain, and the system contract sees the diamond as both subscriber and requester.
              </li>
              <li>
                Forwards only moves of 10 or more ticks. It derives the origin time in milliseconds from the Base block number (200 ms blocks)
                because a <code className="inline">LogRecord</code> carries no timestamp.
              </li>
              <li>
                <code className="inline">AbstractReactive</code> from reactive-lib-omni provides <code className="inline">onlySystem</code> and{" "}
                <code className="inline">pay()</code>. Its immutable sits in the facet bytecode and survives <code className="inline">delegatecall</code>.
              </li>
            </ul>
          </div>
          <div>
            <h3 style={{ marginTop: 0 }}>Hook diamond (Unichain Sepolia)</h3>
            <ul>
              <li>
                Deployed with CREATE2 at a mined address whose low bits are exactly <code className="inline">AFTER_INITIALIZE</code> |{" "}
                <code className="inline">BEFORE_SWAP</code>.
              </li>
              <li>The PoolManager calls the diamond. The fallback delegates to HookFacet, where msg.sender is still the PoolManager.</li>
              <li>
                <code className="inline">onReference</code> requires the Reactive callback proxy as caller and our reactive diamond as the injected
                first argument. Callbacks that arrive out of order never move the reference backwards.
              </li>
              <li>Storage follows the diamond-storage pattern, so facets can be upgraded without moving the hook address.</li>
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
