# DoraHacks submission: Parallax

Ready-to-paste answers for each form field. All numbers come from the testnet runs in `data/` and [LATENCY.md](LATENCY.md).

## Project name
Parallax

## Tagline
The price moved on Base. Your Unichain pool hasn't heard yet. Parallax tells it, and makes the arbitrageur pay LPs for the gap.

## Track
Every Second Counts

## Short description
Parallax is a cross-chain LVR shield for Uniswap v4 LPs. A reactive contract on Reactive Lasna subscribes to the `Swap` events of a reference pool on Base Sepolia. Whenever the price moves more than 10 bp, it calls back into a Uniswap v4 hook on Unichain Sepolia. The hook stores the new reference price. In `beforeSwap`, it charges any swap that moves the pool toward the reference (the arbitrage leg) a surge fee about as large as the gap. The surge decays with a 20 s half-life measured in timestamps. Other flow pays the normal 5 bp. A control pool with the same pair, liquidity and hook, but with the shield off, shows the counterfactual. Both on-chain halves are EIP-2535 diamonds. The hook diamond was mined with CREATE2 so its address carries the v4 permission bits. The reactive diamond runs on Lasna, which works because Reactive Omni executes `react()` as an ordinary transaction, so `delegatecall` into facets behaves as on any EVM chain.

On testnet, the full loop (Base swap → Lasna `react()` → Unichain callback) took **p50 1.8 s and p95 2.6 s on block timestamps** over 40 shocks. In two arbitrage races with a real bot, the control pool's LPs lost 500 pUSD to arbitrage. Over the same shocks, the shielded pool's LPs **gained** 340 pUSD.

## How does it use Reactive Network?
- **Origin event:** `Swap(bytes32 indexed id, address indexed sender, int128, int128, uint160 sqrtPriceX96, uint128, int24 tick, uint24)` emitted by the Uniswap v4 PoolManager on Base Sepolia (`0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408`). The subscription filters on `topic1 =` our pool id `0xc8103e4a…d0d1`.
- **Reactive contract (Lasna):** the Parallax reactive diamond `0x259195A8490e2738f50f48181e577C5Bb8B3E4cd`. `ReactFacet.react()` decodes the tick and normalises it to a canonical pETH/pUSD tick. It forwards only moves of 10 or more ticks since the last forward, and derives the origin block time in ms from the block number (Base Sepolia has 200 ms blocks and a `LogRecord` carries no timestamp). Then it calls `SYSTEM.requestCallbackV_1_0` with `onReference(address(0) /*injected*/, seq, tick, sqrtPrice, originBlock, originTimestampMs, originTxHash, lasnaBlock, lasnaTimestamp)` and emits `ReferenceForwarded`.
- **Callback (Unichain Sepolia):** the Reactive callback proxy `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` calls `onReference` on the hook diamond `0xa89cE82274b7Cdd6408478803Afc9A10FAff9080`. `CallbackReceiverFacet` accepts it only if `msg.sender` is the proxy and the injected first argument is our reactive diamond. It ignores out-of-order sequence numbers, stores the reference, and emits `ReferenceUpdated` with latency telemetry. `HookFacet.beforeSwap` prices every swap against that reference through the v4 dynamic-fee override.
- Subscription, filtering, normalisation, thresholding, origin-time derivation, the callback request and callback authentication all happen on-chain. No keeper or off-chain relayer is involved.

## Deployed contracts and network
Reactive Lasna testnet (5318007), with Base Sepolia (84532) as the origin and Unichain Sepolia (1301) as the destination.

| Contract | Network | Address |
|---|---|---|
| Reactive diamond (reactive contract) | Reactive Lasna | `0x259195A8490e2738f50f48181e577C5Bb8B3E4cd` |
| Hook diamond (Uniswap v4 hook + callback contract) | Unichain Sepolia | `0xa89cE82274b7Cdd6408478803Afc9A10FAff9080` |
| Shielded pool / control pool | Unichain Sepolia | pool ids `0x6e173fca9d67336b5a3eceb74c3174a9ffe6c7c69feb3f6e0ae9cb1e928821d9` / `0xcd0592925d670f632888dd2aa03d473c07e5e30fbc7d5640043e1dc15711768b` |
| Reference pool (Uniswap v4, origin) | Base Sepolia | pool id `0xc8103e4a9533b16e3db6e7f9bef029cac24a16df045ff7328bd3c2fb4e46d0d1` on PoolManager `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408` |

Facet addresses: `contracts/deployments/*.json` and https://akinbola247.github.io/parallax-reactive/contracts/

## Transaction hashes: full loop (origin event → reactive tx → callback)
| # | Base Sepolia origin swap | Lasna reactive tx | Unichain Sepolia callback |
|---|---|---|---|
| 1 | `0xd97bda52af9c1c39f7c54924c84bb6deb0bffe121f1a5c902ab9706684cc3716` | `0x4aa273530344b3c5f3ecff999413cfa767fd2c71c490a55509f800103d4a46a2` | `0xe3117bf163582e054e2853b346a14bb60b831ef83b7a3584d4e26a69c60a2ea5` |
| 2 | `0xf8e35fbea6d61dccb95345f32b311f5eb5a1b4a1777b56c95539622cedc83a30` | `0xba4beaec6a87c9971ecb95f858194832db608127057de4b36cd5a0d114b86445` | `0x2152b25c2840ce08d2110b171df7df1a0390032ffee5766f8f6c75da32d75009` |
| 3 | `0x18198be7c2b90dfa7128a03c391df8188dd42f4cf5ed739b61c566b5d99306bb` | `0x43413137be9eecbbca9cc5a8d22778781d2dd2b7f791517a8f6c571f69880fcd` | `0x4922095530b3ea48e4c9074d51a68efac1895190b291f342d87b0449aff3d170` |
| 4 | `0xe7182fd4199862d20adfb12ddea8cd781109a9fe943de5762215718d38a47620` | `0x6c12c4e5db3e904e3c54d23550f92d605a9cffa9390cb980d091894708fd19a2` | `0xb82c6cfbc22bf30199a61d107cfe0e6945f32e353a533d9bbe4f732a76e69cd2` |
| 5 | `0x0fb692a9d30e958adbc256f6df05b4a615631e58ad632ca5dd317c72eacfcc48` | `0x36238fbdf8755375f1e19d1d2f44a45b30a7333f2791f4d1106b38d97991b96e` | `0x3aee88c4ef5a30e5b737aee911ca2d9a9a7a572d8985b953f0f4b372e607fe2b` |

Explorer links for all 62 recorded loops: https://akinbola247.github.io/parallax-reactive/loops/

## What full-loop latency did you measure, and how?
Over 40 shocks on testnet, a swap on Base Sepolia reached the Parallax callback on Unichain Sepolia in **p50 1,800 ms, p95 2,600 ms, max 2,600 ms**. That figure is the Unichain block timestamp of the callback minus the Base block `timestampMs` of the swap, so it is fully on-chain and reproducible from the explorers, and quantised to Unichain's 1 s timestamps. We also measured with an off-chain watcher on one machine, polling all three chains every 100 ms over public RPC and matching each stage by the origin tx hash, which both the Lasna `ReferenceForwarded` and the Unichain `ReferenceUpdated` events index. The watcher saw the Lasna `react()` log p50 1,835 ms after the Base receipt, and the Unichain callback p50 4,044 ms after it (p95 4,563 ms). The difference between the two clocks is the time public RPC nodes take to serve new blocks and logs. Why it needs Reactive Omni: the shield only works once the callback lands, so the loop time is the window an arbitrageur has to trade at the stale price. In our races, a bot that reacted immediately over public RPC still landed after the callback and paid the surge (−348 pUSD on the shielded pool against +284 pUSD on the control pool). Method, both clocks and raw data: https://github.com/Akinbola247/parallax-reactive/blob/main/LATENCY.md

## Links
- Repo: https://github.com/Akinbola247/parallax-reactive
- Live site: https://akinbola247.github.io/parallax-reactive/
- Fire a shock with your own wallet: https://akinbola247.github.io/parallax-reactive/shock/
- Loop explorer: https://akinbola247.github.io/parallax-reactive/loops/
- Latency: https://akinbola247.github.io/parallax-reactive/latency/
- Demo video: ⟨upload `demo/parallax-walkthrough.webm`, or a re-recording with voice following DEMO_SCRIPT.md, and paste the link here⟩
