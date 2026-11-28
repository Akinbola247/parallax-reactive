# Parallax: demo video script (2:50 target, hard limit 3:00)

## Wallet flow for the recorder (real MetaMask)

- **URL:** https://akinbola247.github.io/parallax-reactive/shock/
- **MetaMask account:** index **3** of the shared testnet mnemonic, `0x82D7DF3F1B26da1ffaA37B746C14EC25d01c3Bb9`. It holds Base Sepolia ETH for gas, pETH and pUSD, and has both tokens approved for the swap router, so every step works. The faucet step works again whenever 10 minutes have passed since that account's last drip.
- Base Sepolia does not need to be added beforehand. Step 02 adds it if MetaMask does not know it.

1. Open the URL. Click **Connect wallet** and approve in MetaMask (account 3).
2. Step 02: click **Switch / add Base Sepolia (84532)** and approve the network switch (or the add) in MetaMask.
3. Step 03: balances appear. Optionally click **Get 20 pETH + 60,000 pUSD** and confirm in MetaMask. The badge goes from "confirm in wallet…" to "pending" to "confirmed", with a Basescan link.
4. Step 04: the direction defaults toward 3,000 pUSD; keep the default and choose **150 bp** or **300 bp**. If an **Approve …** button shows (only if you switch direction to a token that is not approved yet), confirm it first. Then click **Fire shock ▸** and confirm in MetaMask.
5. Step 05: the Base stage confirms within about 1.5 s of signing. Counters for Lasna and Unichain run until each stage lands: about 2 s for Lasna and about 4 s for Unichain, as seen over public RPC. Each stage shows its tx link (Basescan, Reactscan, Uniscan). The loop then replays on a real-time timeline.
6. Step 06: shielded vs control appears. The arbitrage fee is a few % on the shielded pool against 0.05% on the control pool, and it decays every 2 s refresh (halving every 20 s).
7. Optional: open **Loops**, **Latency** and **Live** from the nav for the benchmark context.

Tested end to end on the deployed site on 2026-11-28 (account 3, injected EIP-1193 provider): shock `0x2bd5cd7a…8529` → Lasna `0xeb7fa6…2829` → Unichain `0xd11d3a…a0f5`, shielded fee 3.58% vs control 0.05%.

## Narrated cut

Setup: 1920×1080, browser at 100% zoom on https://akinbola247.github.io/parallax-reactive/. For the live segment, put two terminals under the browser: `npm run arb-bot` on the left and `npm run shock` on the right. Preload one tab each on Basescan, Reactscan and Uniscan for a loop from LATENCY.md.

`demo/parallax-walkthrough.webm` is an automated walkthrough of every page (Playwright, headed Chrome, 1920×1080, no voice). Use it as B-roll or narrate over it.

| # | Time | Shot | Narration |
|---|---|---|---|
| 1 | 0:00–0:15 | `/`: hero, then the big on-chain figure (1,800 ms) | "When ETH moves on Base, the same pair on Unichain keeps quoting the old price. The first arbitrageur takes that gap from LPs. Parallax is a Uniswap v4 hook that hears about the move through Reactive Network, in about 1.8 seconds end to end, and makes that arbitrage pay for it." |
| 2 | 0:15–0:40 | `/mechanism`: the three stations, the fee-curve slider dragged 0 → 40 s, the diamond diagram | "A reactive contract on Lasna subscribes to Swap events of our reference pool on Base Sepolia. On every move above ten ticks it requests a callback to Unichain. The hook stores the new reference. In beforeSwap, a swap that pulls the pool toward the reference, which is the arbitrage leg, pays a surge about as large as the gap. Other flow pays 5 bp. The surge halves every 20 seconds, measured in timestamps. Both sides are EIP-2535 diamonds, including the reactive contract on Lasna." |
| 3 | 0:40–1:15 | `/shock` with MetaMask: connect, switch to Base Sepolia, fire a 150 bp shock, watch steps 05 and 06 fill in | "Now from a wallet. I connect MetaMask, switch to Base Sepolia and fire a 1.5% shock on the reference pool. Base confirms, Lasna's reactive transaction lands, then the callback on Unichain, each with its own explorer link. The shielded pool now charges an arbitrageur a few percent and the control pool still charges 5 bp." |
| 4 | 1:10–1:40 | `/loops` → click a row → `/loops/[id]`: the timeline animates in real time, then click the three explorer links | "Every loop is traced. This one: the origin swap on Base Sepolia, the reactive transaction on Lasna emitting ReferenceForwarded with the origin tx hash, and the callback on Unichain, delivered by the Reactive callback proxy to our hook diamond, which checks both the proxy and the reactive sender." |
| 5 | 1:40–2:15 | `/latency`: strip plot, both-clocks table, method | "Forty shocks. On block timestamps, Base swap to Unichain callback: p50 1.8 seconds, p95 2.6. An off-chain watcher polling public RPC sees it about 4 seconds after the Base receipt, and that gap is RPC lag. We report both clocks." |
| 6 | 2:15–2:40 | `/latency`, the window section with both races | "Does it protect LPs? Same shocks, same bot, two pools. The control pool's LPs lost 500 pUSD to arbitrage. The shielded pool's LPs gained 340. The honest caveat: an arbitrageur who lands before the callback still pays the base fee, so the window is the loop latency, and every second Reactive Omni takes off it goes to LPs." |
| 7 | 2:40–2:50 | `/contracts`, then `/docs` and the GitHub README | "Addresses, facets and explorer links are here, along with 56 Foundry tests and a runbook to reproduce everything. That's Parallax." |
