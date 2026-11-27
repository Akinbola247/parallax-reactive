# DoraHacks submission: Parallax

Ready-to-paste answers. Values marked ⟨…⟩ are filled from LATENCY.md and `contracts/deployments/*.json` once the testnet run completes.

## Project name
Parallax

## Tagline
A cross-chain LVR shield for Uniswap v4 LPs: the price moved on Base, Reactive tells your Unichain pool, and arbitrage pays the gap to LPs.

## Track
Every Second Counts

## Short description (one paragraph)
Parallax protects Uniswap v4 LPs from cross-chain stale-price arbitrage (loss-versus-rebalancing). A reactive contract on Reactive Lasna subscribes to `Swap` events of a reference pool on Base Sepolia (200 ms blocks). Whenever the price moves more than 10 bp, it calls back into a Uniswap v4 hook on Unichain Sepolia. The hook stores the new reference price. In `beforeSwap` it charges swaps that move the pool toward the reference, which is the arbitrage leg, a surge fee about as large as the gap. The surge decays with a timestamp half-life. Other flow pays the normal fee. A control pool with the same pair, liquidity and hook, but with the shield off, shows the counterfactual. Both on-chain halves are EIP-2535 diamonds: the hook diamond is mined via CREATE2 to carry its v4 permission bits, and the reactive diamond runs on Lasna. We measured the full loop, Base swap → Lasna `react()` → Unichain callback, over ⟨N⟩ shocks: p50 ⟨X⟩ ms, p95 ⟨Y⟩ ms.

## What does it do / How does it use Reactive?
- **Origin event:** `Swap(bytes32 indexed id, …)` on the Uniswap v4 PoolManager on Base Sepolia, filtered by `topic1 = poolId` of our reference pool.
- **Reactive contract (Lasna):** an EIP-2535 diamond. `ReactFacet.react()` decodes the swap's tick, converts it to a canonical pETH/pUSD tick, applies a 10-tick threshold, derives the origin block time in ms from the block number, and calls `SYSTEM.requestCallbackV_1_0` with `onReference(address(0) /*injected sender*/, seq, tick, sqrtPrice, originBlock, originTimestampMs, originTxHash, lasnaBlock, lasnaTimestamp)`.
- **Callback (Unichain Sepolia):** the callback proxy calls `onReference` on the hook diamond. `CallbackReceiverFacet` checks `msg.sender == callback proxy` and the injected sender `== our reactive diamond`, stores the reference, and emits `ReferenceUpdated` with latency telemetry. `HookFacet.beforeSwap` then prices every swap against it through the v4 dynamic-fee override.
- The reactive contract does the real work: subscription, filtering, normalisation, thresholding, origin-time derivation and the callback request all happen on-chain on Reactive, with no keeper or off-chain relayer.

## Deployed contracts (network: Reactive Lasna testnet + Base Sepolia + Unichain Sepolia)
| Contract | Network | Address |
|---|---|---|
| Reactive diamond (reactive contract) | Reactive Lasna (5318007) | ⟨lasna.diamond⟩ |
| Hook diamond (callback contract + v4 hook) | Unichain Sepolia (1301) | ⟨unichain.hook⟩ |
| Reference pool (Uniswap v4, origin) | Base Sepolia (84532) | PoolManager `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408`, pool id ⟨poolId⟩ |
| Shielded pool / control pool | Unichain Sepolia | pool ids ⟨shieldedPoolId⟩ / ⟨controlPoolId⟩ |

## Transaction hashes: full loop (origin event → reactive tx → callback)
| # | Base Sepolia origin swap | Lasna reactive tx | Unichain Sepolia callback |
|---|---|---|---|
| 1 | ⟨⟩ | ⟨⟩ | ⟨⟩ |

## What full-loop latency did you measure, and how?
⟨Copied from the first paragraph of LATENCY.md once the benchmark runs.⟩

## Links
- Repo: https://github.com/Akinbola247/parallax-reactive
- Live site: https://akinbola247.github.io/parallax-reactive/
- Demo video: ⟨link⟩
- Latency methodology and raw data: https://github.com/Akinbola247/parallax-reactive/blob/main/LATENCY.md
