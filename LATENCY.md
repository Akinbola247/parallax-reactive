# Latency: Base Sepolia → Reactive Lasna → Unichain Sepolia

> **Answer to the submission question.** We closed **40 loops** on testnet (2026-11-27). In each one, a swap on Base Sepolia triggered `react()` on Reactive Lasna, which triggered the Parallax callback on Unichain Sepolia. **On-chain, from the Base block time of the swap (ms) to the Unichain block time of the callback (s), the full loop took p50 1,800 ms, p95 2,600 ms, max 2,600 ms**, quantised to Unichain's 1 s timestamps. We also measured it with an off-chain watcher on one machine, polling all three chains every 100 ms over public RPC. The watcher saw the Unichain `ReferenceUpdated` log p50 4,044 ms (p95 4,563 ms) after it saw the Base receipt. Lasna's `react()` log was visible p50 1,835 ms after the Base receipt. The gap between the two clocks is the time public RPC nodes take to serve new blocks and logs.

Raw data: `data/bench-testnet-latency-latest.json` (40 rows, 0 failed or timed out). Regenerate with `npm run report`.

## What is measured

Each shock is a swap on the Base Sepolia reference pool that moves the price by 80 to 300 ticks (0.8% to 3%), alternating direction. That is always above the reactive contract's 10-tick threshold, so every shock should close a loop. For each shock, `scripts/src/bench.ts` records:

| Stage | Identified by | Chain clock | Observer clock |
|---|---|---|---|
| Origin | shock tx hash | Base block `timestampMs` (200 ms blocks, ms resolution) | first poll that returns the receipt |
| Reactive | `ReferenceForwarded` log on the Lasna reactive diamond, `originTxHash` indexed | Lasna block timestamp (1 s resolution) | first poll that returns the log |
| Destination | `ReferenceUpdated` log on the Unichain hook, `originTxHash` indexed | Unichain block timestamp (1 s resolution) | first poll that returns the log |

The **observer clock** is the headline because all three readings come from one process on one machine, so clock skew between chains cannot distort it. Its error is bounded by the polling interval (100 ms) plus RPC response time, and it adds roughly equal delay at both ends of a span. The **chain clock** is fully on-chain and reproducible from the explorers, but Lasna and Unichain report whole seconds, so it is quantised to 1 s.

The hook also writes its own coarse figure on-chain: `loopLatencyMs = Unichain block.timestamp × 1000 − originTimestampMs` in `ReferenceUpdated`. `originTimestampMs` is computed on Lasna from the Base block number (200 ms cadence, anchored at deploy) because a Reactive `LogRecord` has no timestamp field.

## Results (observer clock)

| Stage | n | p50 (ms) | p95 (ms) | max (ms) | min (ms) |
|---|---:|---:|---:|---:|---:|
| Shock sent → Base receipt seen | 40 | 1,053 | 1,341 | 1,968 | 967 |
| Base receipt seen → Lasna `ReferenceForwarded` seen | 40 | 1,835 | 2,167 | 2,808 | 1,303 |
| Lasna log seen → Unichain `ReferenceUpdated` seen | 40 | 2,178 | 2,764 | 3,145 | 402 |
| **Full loop: Base receipt seen → Unichain callback seen** | 40 | 4,044 | 4,563 | 4,950 | 2,493 |
| Shock sent → Unichain callback seen | 40 | 5,103 | 5,634 | 6,151 | 3,979 |

## Results (chain clock)

| Stage | n | p50 (ms) | p95 (ms) | max (ms) | min (ms) |
|---|---:|---:|---:|---:|---:|
| Base block time (ms) → Lasna block time | 40 | -1,000 | -400 | 0 | -2,000 |
| Lasna block time → Unichain block time | 40 | 3,000 | 3,000 | 3,000 | 2,000 |
| **Full loop: Base block time → Unichain block time** | 40 | 1,800 | 2,600 | 2,600 | 1,000 |

## Sample loops

| # | Base Sepolia: origin swap | Lasna: react() | Unichain Sepolia: callback | observed loop (ms) |
|---|---|---|---|---:|
| 0 | [0xd97bda52…](https://sepolia.basescan.org/tx/0xd97bda52af9c1c39f7c54924c84bb6deb0bffe121f1a5c902ab9706684cc3716) | [0x4aa27353…](https://lasna.reactscan.net/tx/0x4aa273530344b3c5f3ecff999413cfa767fd2c71c490a55509f800103d4a46a2) | [0xe3117bf1…](https://sepolia.uniscan.xyz/tx/0xe3117bf163582e054e2853b346a14bb60b831ef83b7a3584d4e26a69c60a2ea5) | 4,530 |
| 1 | [0xf8e35fbe…](https://sepolia.basescan.org/tx/0xf8e35fbea6d61dccb95345f32b311f5eb5a1b4a1777b56c95539622cedc83a30) | [0xba4beaec…](https://lasna.reactscan.net/tx/0xba4beaec6a87c9971ecb95f858194832db608127057de4b36cd5a0d114b86445) | [0x2152b25c…](https://sepolia.uniscan.xyz/tx/0x2152b25c2840ce08d2110b171df7df1a0390032ffee5766f8f6c75da32d75009) | 4,458 |
| 2 | [0x18198be7…](https://sepolia.basescan.org/tx/0x18198be7c2b90dfa7128a03c391df8188dd42f4cf5ed739b61c566b5d99306bb) | [0x43413137…](https://lasna.reactscan.net/tx/0x43413137be9eecbbca9cc5a8d22778781d2dd2b7f791517a8f6c571f69880fcd) | [0x49220955…](https://sepolia.uniscan.xyz/tx/0x4922095530b3ea48e4c9074d51a68efac1895190b291f342d87b0449aff3d170) | 3,524 |
| 3 | [0xe7182fd4…](https://sepolia.basescan.org/tx/0xe7182fd4199862d20adfb12ddea8cd781109a9fe943de5762215718d38a47620) | [0x6c12c4e5…](https://lasna.reactscan.net/tx/0x6c12c4e5db3e904e3c54d23550f92d605a9cffa9390cb980d091894708fd19a2) | [0xb82c6cfb…](https://sepolia.uniscan.xyz/tx/0xb82c6cfbc22bf30199a61d107cfe0e6945f32e353a533d9bbe4f732a76e69cd2) | 4,044 |
| 4 | [0x0fb692a9…](https://sepolia.basescan.org/tx/0x0fb692a9d30e958adbc256f6df05b4a615631e58ad632ca5dd317c72eacfcc48) | [0x36238fbd…](https://lasna.reactscan.net/tx/0x36238fbdf8755375f1e19d1d2f44a45b30a7333f2791f4d1106b38d97991b96e) | [0x3aee88c4…](https://sepolia.uniscan.xyz/tx/0x3aee88c4ef5a30e5b737aee911ca2d9a9a7a572d8985b953f0f4b372e607fe2b) | 4,258 |
| 5 | [0xa4010afe…](https://sepolia.basescan.org/tx/0xa4010afecf295778814d8dc8f896559a91dd20a70d0ce7b2387d0728bba357d7) | [0x2352b23e…](https://lasna.reactscan.net/tx/0x2352b23e209a6b2bc79a23f6d7b63fc6f0d2f96d4301591802e97e8a77611867) | [0xab9f5075…](https://sepolia.uniscan.xyz/tx/0xab9f5075548af6e9b6903bbea74283bbf49c7f96a1f255a9e12060140940360e) | 3,386 |
| 6 | [0xcc231221…](https://sepolia.basescan.org/tx/0xcc2312218de1566a0d23ddf01e4bdafa45a4ad6c57924e6f1fda66beee495cdd) | [0x848822d4…](https://lasna.reactscan.net/tx/0x848822d4f9578ec0512990ffc7a941dfdf307c18b504ae1221e242172003ecd7) | [0x5fde68e7…](https://sepolia.uniscan.xyz/tx/0x5fde68e751caea7b34f4b9c47a7a22cd77a7eadc0d5527199aef73201ee76fe5) | 3,860 |
| 7 | [0xa34cd1af…](https://sepolia.basescan.org/tx/0xa34cd1af5ff3c830de1945923494455ec90635890fc48a9368b5c2e5e32ccfd5) | [0x089875d3…](https://lasna.reactscan.net/tx/0x089875d3906091714b14f6bde74edb57846aadd6f91b0d4e9097ece5f7428e46) | [0x579a15d4…](https://sepolia.uniscan.xyz/tx/0x579a15d4d5e607b484c9ec8c751a054f583b5d6bf936c630bb2210c9212da153) | 4,053 |
| 8 | [0xf8a28411…](https://sepolia.basescan.org/tx/0xf8a28411824f0be7254680b357031df7b209a7ba754f7bb48225472e0651a551) | [0x449752e7…](https://lasna.reactscan.net/tx/0x449752e76573dc8a56845bd5fb87ecbabec3e73a8c4df762168b05759e810c9a) | [0x1d5e1bf8…](https://sepolia.uniscan.xyz/tx/0x1d5e1bf8f1fe02b7110213e5b2f7fe8b18873454866f4b8da9381f4085773c4b) | 4,027 |
| 9 | [0xd2848972…](https://sepolia.basescan.org/tx/0xd2848972e5c8af1df61efbb6360b59f8bb9a1f1d6fe801aa500e53e419298c53) | [0x5261a311…](https://lasna.reactscan.net/tx/0x5261a311f66853698dc42f7e10b57fa188761fbc8c1349a42a0d654f31eef38a) | [0x181664ff…](https://sepolia.uniscan.xyz/tx/0x181664ff86bdfa38c176444a3e43cd397883ec09134cf3d1f275145f10740640) | 4,441 |

The full list (with block numbers and both clocks) is in the raw JSON.

## What the shield did to a real arbitrageur

Two more runs fired shocks while `arb-bot` raced both Unichain pools. The bot watches Base over public RPC, previews the hook's fee, and sends a swap that takes only the profitable part of the gap. After the callback lands, a second pass takes whatever is still profitable at the surge price. Profit is valued at the Base reference price, so the arbitrageur's profit is exactly the LPs' loss against rebalancing (LVR) on those trades.

### Run A: bot reacts as soon as it sees the Base receipt (12 shocks)

| Pool | arb trades landing before the callback | after the callback | arbitrageur profit = LP loss vs reference (pUSD) |
|---|---:|---:|---:|
| shielded | 0 | 12 | -348.05 |
| control | 0 | 12 | 283.97 |

### Run B: bot reacts 3 s after the Base receipt (12 shocks)

| Pool | arb trades landing before the callback | after the callback | arbitrageur profit = LP loss vs reference (pUSD) |
|---|---:|---:|---:|
| shielded | 0 | 14 | 8.30 |
| control | 0 | 10 | 216.02 |

In run A, the bot's swaps were priced before the callback (it previewed the base fee) but landed after it, so on the shielded pool they paid the surge. The shielded arbitrageur therefore *lost* money, which the LPs gained, while the control pool's LPs lost to the same trades. The window in which an arbitrageur could still trade at the old reference was never hit in these runs: our bot, reading public RPC, was slower than the Reactive loop. A searcher with a direct sequencer feed and co-located infrastructure would be faster. For that searcher the window is roughly the on-chain loop time above (Base block → Unichain block), minus their own reaction and inclusion time. Shortening the loop on the Reactive side shrinks it directly.

## Caveats

- Lasna block timestamps trail Base's clock: the Lasna block holding `react()` often carries a timestamp earlier than the Base block of the swap that triggered it. That is why the Base → Lasna chain-clock row is negative. We do not quote a Lasna-only chain-clock split; per-hop figures use the observer clock.
- Public RPC endpoints (sepolia.base.org, sepolia.unichain.org, lasna-rpc.rnk.dev) add response time to the observer clock.
- Lasna and Unichain timestamps are whole seconds, so chain-clock values are multiples of about 1,000 ms, offset by Base's millisecond origin.
- Polling at 100 ms means each observed time is late by 0 to 100 ms plus RPC latency.
