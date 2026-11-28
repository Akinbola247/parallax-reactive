<p align="center">
  <img src="web/public/og.png" alt="Parallax" width="720">
</p>

# Parallax

**Parallax is a cross-chain LVR shield for Uniswap v4 LPs.** A reactive contract on Reactive Lasna watches a reference pool on Base Sepolia. Through a Reactive callback it updates a Uniswap v4 hook on Unichain Sepolia. While the local pool is stale, the hook charges arbitrage a surge fee about as large as the price gap, so the value goes to LPs instead of the first arbitrageur.

- **Try it with a wallet:** https://akinbola247.github.io/parallax-reactive/shock/. Connect MetaMask, switch to Base Sepolia, take test tokens from the in-app faucet, fire a real price shock, and watch its loop close across three chains
- **Live site:** https://akinbola247.github.io/parallax-reactive/, with pages [/live](https://akinbola247.github.io/parallax-reactive/live/) (shielded vs control monitor), [/loops](https://akinbola247.github.io/parallax-reactive/loops/) (every loop, each with its own page), [/latency](https://akinbola247.github.io/parallax-reactive/latency/), [/mechanism](https://akinbola247.github.io/parallax-reactive/mechanism/), [/contracts](https://akinbola247.github.io/parallax-reactive/contracts/) and [/docs](https://akinbola247.github.io/parallax-reactive/docs/)
- **Videos (no voice):** [`demo/parallax-walkthrough.webm`](demo/parallax-walkthrough.webm), a 1:55 tour of every page, and [`demo/parallax-wallet-flow.webm`](demo/parallax-wallet-flow.webm), a wallet firing a real shock on the live site with the loop closing on testnet. The narrated shot list and the MetaMask recorder steps are in DEMO_SCRIPT.md
- **Track:** Reactive Omni Buildathon, *Every Second Counts*
- **Loop:** Base Sepolia `Swap` → Reactive Lasna `react()` → Unichain Sepolia `onReference()` → `beforeSwap` dynamic fee
- **Latency results:** [LATENCY.md](LATENCY.md) · **Submission answers:** [SUBMISSION.md](SUBMISSION.md) · **Demo script:** [DEMO_SCRIPT.md](DEMO_SCRIPT.md)

---

## The problem

The same pair often trades on several chains. When the price moves on one venue, say Base with its 200 ms blocks, a pool on another chain keeps quoting the old price until someone trades it back. The first arbitrageur buys at the stale price and keeps the difference. LPs pay for it. This loss is called **loss-versus-rebalancing (LVR)**, and it grows with how long the stale quote survives.

A pool cannot defend itself because it does not know the price elsewhere. Oracles push on heartbeats, and keepers need servers. A Reactive contract can react to the price-moving event itself.

## How it works

```mermaid
sequenceDiagram
    autonumber
    participant T as Trader (Base Sepolia)
    participant PB as v4 PoolManager<br/>reference pool pETH/pUSD
    participant R as Parallax reactive diamond<br/>(Reactive Lasna)
    participant CP as Callback proxy<br/>(Unichain Sepolia)
    participant H as Parallax hook diamond<br/>(Unichain Sepolia)
    participant A as Arbitrageur

    T->>PB: swap (price moves)
    PB-->>R: Swap(id = pool, …, tick) via subscription
    Note over R: react(): canonical tick, 10-tick threshold,<br/>origin time from block number (200 ms blocks)
    R->>CP: requestCallbackV_1_0(onReference(seq, tick, origin block/ms/tx, …))
    CP->>H: onReference(reactiveSender, …)
    Note over H: check proxy + injected sender, store reference,<br/>emit ReferenceUpdated (latency telemetry)
    A->>H: swap toward the reference (beforeSwap)
    H-->>A: fee = base + gap × capture × 2^(−t/half-life)
```

1. **Origin (Base Sepolia).** A vanilla Uniswap v4 pool, pETH/pUSD with a static 0.05% fee and no hook, is the reference venue. Parallax needs nothing from it beyond its `Swap` events, so it would work against any existing v4 pool.
2. **Reactive (Lasna).** The reactive diamond subscribes to `Swap(bytes32 indexed id, address indexed sender, …)` on the Base Sepolia PoolManager with `topic1 = poolId`. `react()` decodes `sqrtPriceX96` and `tick` and converts them to a *canonical tick*: the price of pETH in pUSD, whichever token sorts first on either chain. It forwards only moves of at least 10 ticks (about 10 bp) since the last forwarded one. It also derives the origin block time in milliseconds from the block number, because a `LogRecord` carries no timestamp and Base Sepolia produces blocks on a fixed 200 ms cadence. The anchor block is read from Base's `timestampMs` at deploy time, and the benchmark re-checks every derived value against the real block.
3. **Destination (Unichain Sepolia).** The hook is an EIP-2535 diamond deployed with CREATE2 at a mined address that carries exactly the `AFTER_INITIALIZE` and `BEFORE_SWAP` permission bits. `onReference` accepts calls only from the Reactive callback proxy, and only when the injected first argument equals our reactive diamond. In `beforeSwap`, the hook compares the pool's canonical tick with the reference:
   - a swap that moves the pool **toward** the reference is the arbitrage leg. It pays `base + |gap| × 100 pips/tick × capture × decay`, capped at `maxFee`;
   - a swap that moves the pool **away** from the reference, or any swap inside a 5-tick deadband, pays the base fee;
   - `decay = 2^(−t / halfLife)`, where `t` is time since the reference landed and comes from `block.timestamp`, never block counts.

   The fee is returned through the v4 dynamic-fee override (`fee | OVERRIDE_FEE_FLAG`). Pools that are not dynamic-fee are rejected in `afterInitialize`.
4. **Control pool.** A second pool with the same pair, liquidity and hook has the shield switched off (`setPoolShielded(id, false)`). It records the same divergence telemetry but always charges the base fee, so it is an exact counterfactual.

Defaults: base fee 0.05%, capture 90%, half-life 20 s, cap 10%, deadband 5 ticks, reactive threshold 10 ticks. Because the surge decays, the fee drops over time, and arbitrageurs effectively bid in a Dutch auction for the right to rebalance the pool. The pool still converges, and most of the gap goes to LPs as fees.

## Why it needs Reactive Omni

The shield only works after the callback lands. Between the Base swap and the callback, an arbitrageur who reaches Unichain first still trades at the old reference. **Reactive Omni sets the size of that window,** so we measured it end to end. See [LATENCY.md](LATENCY.md) and the *Window* section of the site. The same design run through an off-chain keeper would need a server watching Base and a hot key on Unichain. Here, the subscription, the threshold logic, the callback and its authentication are all on-chain.

## Architecture

```
contracts/                     Foundry
  src/diamond/                 EIP-2535 core shared by both chains (Diamond, LibDiamond, cut/loupe/ownership facets)
  src/hook/                    Unichain hook diamond: facets + LibShield (AppStorage + fee maths) + LibTelemetry
  src/reactive/                Lasna reactive diamond: ReactFacet, ReactiveConfigFacet, LibReactive
  src/deploy/ParallaxCuts.sol  single source of truth for facet selectors
  script/                      DeployOrigin (Base), DeployReactive + ConnectReactive (Lasna), DeployHook (Unichain)
  test/                        unit, fuzz, v4 PoolManager and full-loop tests
scripts/                       TypeScript (viem): shock, arb-bot, bench, report, relay-local, deploy-all.sh
web/                           Next.js static export (GitHub Pages), multipage: overview, live, loops/[id], latency, mechanism, contracts, docs
data/                          benchmark output (JSON), summary used by LATENCY.md and the site
```

### Hook diamond (Unichain Sepolia)

| Facet | Selectors | Role |
|---|---|---|
| `DiamondCutFacet` | `diamondCut` | EIP-2535 upgrades, owner only |
| `DiamondLoupeFacet` | `facets`, `facetFunctionSelectors`, `facetAddresses`, `facetAddress`, `supportsInterface` | Introspection, ERC-165 |
| `OwnershipFacet` | `owner`, `transferOwnership` | ERC-173 |
| `HookFacet` | `afterInitialize`, `beforeSwap`, `previewFee` | v4 entry points reached by PoolManager → `Diamond.fallback` → `delegatecall`. `msg.sender` inside the facet is the PoolManager |
| `ShieldConfigFacet` | `setConfig`, `setPaused`, `setPoolShielded`, `setDefaultShielded`, `setReactiveSender`, `setCallbackProxy`, views | Fee curve, half-life, pause, trust anchors |
| `CallbackReceiverFacet` | `onReference`, `pay`, `coverDebt`, `withdraw` | Reactive callback with two checks (proxy, injected sender), plus fee settlement with the proxy |
| `TelemetryFacet` | `currentReference`, `telemetry`, `referenceAge` | Latency and shield counters |

Storage uses the diamond-storage pattern: `LibShield.Storage` sits at `keccak256("parallax.hook.shield.storage.v1") - 1`, and `LibDiamond` uses its own slot.

### Reactive diamond (Reactive Lasna)

| Facet | Selectors | Role |
|---|---|---|
| `DiamondCutFacet`, `DiamondLoupeFacet`, `OwnershipFacet` | as above | Same core |
| `ReactFacet` | `react`, `pay`, `_SERVICE_PROVIDER` | Inherits `AbstractReactive` from `reactive-lib-omni`. `onlySystem` and `pay()` work through `delegatecall` because `_SERVICE_PROVIDER` is an immutable in the facet's bytecode |
| `ReactiveConfigFacet` | `subscribe`, `unsubscribe`, `setDestination`, `setThreshold`, `setClock`, `setPaused`, `coverDebt`, `withdraw`, `reactiveConfig`, `reactiveState` | Subscription lifecycle and configuration |

**Why the reactive side is also a diamond.** On Reactive Omni, `react()` runs as an ordinary transaction on the contract's own state. There is no separate ReactVM copy, so `delegatecall` into facets behaves exactly as on any EVM chain. The system contract sees the diamond as the subscriber and the callback requester, because the facet's code runs in the diamond's context. We tested this early: the full deploy, including `SYSTEM.subscribe()` from the initializer and `requestCallbackV_1_0()` from `react()`, ran against an anvil fork of Lasna that executes the real system-contract code. On testnet, the deployed diamond receives reactive transactions; the transaction hashes are below.

**Callback authentication in a diamond.** `reactive-lib-omni`'s `AbstractCallback` keeps the proxy and the trusted sender in immutables. The diamond keeps both in storage instead, so the owner can rotate the trusted reactive contract without moving the hook. Moving the hook is expensive because its address encodes the v4 permission bits. The checks themselves are the same: `msg.sender == callbackProxy` and `firstArg == reactiveSender`. Per the Omni docs, the injected first argument is the reactive contract's address, which is what we check.

## Deployed contracts

| Contract | Network | Address |
|---|---|---|
| **Reactive diamond** (reactive contract) | Reactive Lasna (5318007) | [`0x259195A8490e2738f50f48181e577C5Bb8B3E4cd`](https://lasna.reactscan.net/address/0x259195A8490e2738f50f48181e577C5Bb8B3E4cd) |
| ReactFacet / ReactiveConfigFacet | Reactive Lasna | `0xf74Ee02a19C07914ED2397488287e40123A1796A` / `0x8a2Ecd2FE22d289e58b3fC636a9776A79982cc67` |
| **Hook diamond** (v4 hook + callback contract) | Unichain Sepolia (1301) | [`0xa89cE82274b7Cdd6408478803Afc9A10FAff9080`](https://sepolia.uniscan.xyz/address/0xa89cE82274b7Cdd6408478803Afc9A10FAff9080). The low 14 bits are `0x1080` = `AFTER_INITIALIZE | BEFORE_SWAP`, CREATE2 salt `0x…9500` |
| HookFacet / ShieldConfigFacet / CallbackReceiverFacet / TelemetryFacet | Unichain Sepolia | `0x707a8f9786d1d4B1cAAb8F69D6be80b1a5fD0f63` / `0xe7F96F453eE1103CE9120A639B2ED29139F8C3C8` / `0xB911f6524D9a31E81d1ae295010dbdA601A325e5` / `0x63ECdE8b5a9431C3F6dFf723A434F914a1aB57BF` |
| Shielded pool (dynamic fee, tick spacing 60) | Unichain Sepolia | pool id `0x6e173fca9d67336b5a3eceb74c3174a9ffe6c7c69feb3f6e0ae9cb1e928821d9` |
| Control pool (same hook, shield off, tick spacing 10) | Unichain Sepolia | pool id `0xcd0592925d670f632888dd2aa03d473c07e5e30fbc7d5640043e1dc15711768b` |
| pETH / pUSD | Unichain Sepolia | `0xd1Ec9252ABcB844437086F82282E1193B2a9A9bB` / `0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b` |
| **Reference pool** (vanilla v4, 0.05%, no hook) | Base Sepolia (84532) | pool id `0xc8103e4a9533b16e3db6e7f9bef029cac24a16df045ff7328bd3c2fb4e46d0d1` on PoolManager `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408` |
| pETH / pUSD | Base Sepolia | `0xd1Ec9252ABcB844437086F82282E1193B2a9A9bB` / `0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b` |
| In-app faucet (20 pETH + 60k pUSD, 10 min cooldown by timestamp) | Base Sepolia | `0x76a39dEE4DF9Cf9c8f9D4b3adc412F99c8dA77E0` |

All addresses, facets included, are in [`contracts/deployments/`](contracts/deployments). Deployment transactions are in `contracts/broadcast/`. The hook diamond was created in Unichain Sepolia tx [`0xc77f68d5…`](https://sepolia.uniscan.xyz/tx/0xc77f68d515bf40e63e1a44159ab57a43aa767ba87e6ea0972760cd1217775434), and the reactive diamond in Lasna tx [`0xd72237fe…`](https://lasna.reactscan.net/tx/0xd72237fe93d3b1d8650b9177bf16c0fcfbb9c25e4a81a926bc84a7f10b808376).

**Source verification** (`scripts/verify-all.sh`, no paid API keys): every Lasna contract, including the reactive diamond and its facets, is verified on Sourcify, as the Reactive docs recommend. On Unichain Sepolia Blockscout, the hook diamond, every hook facet, the init contract, pETH and pUSD are verified. On Base Sepolia Blockscout, pETH, pUSD and the faucet are verified. Blockscout rate-limits unauthenticated submissions, so the script spaces them out.

Third-party addresses (checked against official docs and `cast code` on 2026-11-27):

| What | Address | Source |
|---|---|---|
| Reactive callback proxy, Unichain Sepolia | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` | dev.reactive.network/origins-and-destinations. ERC-1967 proxy, implementation `0xd00a7f90…f784`. The other address seen in community repos (`0x9299…7FC4`) has code but is not in the official docs |
| Reactive callback proxy, Base Sepolia | `0x476F44b11F5C942c58f4c8E3d0300E5710743585` | same page |
| Lasna system contract | `0x8888888888888888888888888888888888888888` | chain id 5318007, RPC `https://lasna-rpc.rnk.dev/` |
| Lasna faucet (Base Sepolia side) | `0x2afaFD298b23b62760711756088F75B7409f5967` | `request(address)` payable, 1 ETH → 100 lREACT |
| v4 PoolManager / PoolSwapTest / PoolModifyLiquidityTest / StateView, Base Sepolia | `0x05E7…3408` / `0x8b5b…d3b9` / `0x3742…3039` / `0x5712…b9b4` | developers.uniswap.org v4 deployments |
| v4 PoolManager / PoolSwapTest / PoolModifyLiquidityTest / StateView, Unichain Sepolia | `0x00b0…62ac` / `0x9140…99a4` / `0x5fa7…a7ab` / `0xc199…6222` | same |

## Full-loop transactions

Each row is one loop: a swap on Base Sepolia, the reactive transaction on Lasna (sent by a Reactive validator to the system contract, which calls our diamond's `react()`), and the callback on Unichain Sepolia (sent to the Reactive callback proxy `0x775c…66C1`, which calls `onReference` on the hook diamond).

| # | Base Sepolia: origin swap | Reactive Lasna: `react()` → `ReferenceForwarded` | Unichain Sepolia: callback → `ReferenceUpdated` | on-chain ms |
|---|---|---|---|---:|
| 1 | [`0xd97bda52…3716`](https://sepolia.basescan.org/tx/0xd97bda52af9c1c39f7c54924c84bb6deb0bffe121f1a5c902ab9706684cc3716) | [`0x4aa27353…46a2`](https://lasna.reactscan.net/tx/0x4aa273530344b3c5f3ecff999413cfa767fd2c71c490a55509f800103d4a46a2) | [`0xe3117bf1…2ea5`](https://sepolia.uniscan.xyz/tx/0xe3117bf163582e054e2853b346a14bb60b831ef83b7a3584d4e26a69c60a2ea5) | 2,400 |
| 2 | [`0xf8e35fbe…3a30`](https://sepolia.basescan.org/tx/0xf8e35fbea6d61dccb95345f32b311f5eb5a1b4a1777b56c95539622cedc83a30) | [`0xba4beaec…6445`](https://lasna.reactscan.net/tx/0xba4beaec6a87c9971ecb95f858194832db608127057de4b36cd5a0d114b86445) | [`0x2152b25c…5009`](https://sepolia.uniscan.xyz/tx/0x2152b25c2840ce08d2110b171df7df1a0390032ffee5766f8f6c75da32d75009) | 2,600 |
| 3 | [`0x18198be7…06bb`](https://sepolia.basescan.org/tx/0x18198be7c2b90dfa7128a03c391df8188dd42f4cf5ed739b61c566b5d99306bb) | [`0x43413137…0fcd`](https://lasna.reactscan.net/tx/0x43413137be9eecbbca9cc5a8d22778781d2dd2b7f791517a8f6c571f69880fcd) | [`0x49220955…d170`](https://sepolia.uniscan.xyz/tx/0x4922095530b3ea48e4c9074d51a68efac1895190b291f342d87b0449aff3d170) | 1,800 |
| 4 | [`0xe7182fd4…7620`](https://sepolia.basescan.org/tx/0xe7182fd4199862d20adfb12ddea8cd781109a9fe943de5762215718d38a47620) | [`0x6c12c4e5…19a2`](https://lasna.reactscan.net/tx/0x6c12c4e5db3e904e3c54d23550f92d605a9cffa9390cb980d091894708fd19a2) | [`0xb82c6cfb…9cd2`](https://sepolia.uniscan.xyz/tx/0xb82c6cfbc22bf30199a61d107cfe0e6945f32e353a533d9bbe4f732a76e69cd2) | 1,800 |
| 5 | [`0x0fb692a9…cc48`](https://sepolia.basescan.org/tx/0x0fb692a9d30e958adbc256f6df05b4a615631e58ad632ca5dd317c72eacfcc48) | [`0x36238fbd…b96e`](https://lasna.reactscan.net/tx/0x36238fbdf8755375f1e19d1d2f44a45b30a7333f2791f4d1106b38d97991b96e) | [`0x3aee88c4…fe2b`](https://sepolia.uniscan.xyz/tx/0x3aee88c4ef5a30e5b737aee911ca2d9a9a7a572d8985b953f0f4b372e607fe2b) | 2,200 |

The benchmark recorded 62 complete loops (40 latency, 22 from the arbitrage races). They are listed with explorer links at https://akinbola247.github.io/parallax-reactive/loops/ and in [`data/`](data). On-chain, the hook reports `telemetry().loopsClosed = 69` (every callback ever accepted, rehearsal shocks included) with 0 stale callbacks, matching the reactive diamond's `forwarded = 69`.

## Latency

Every forwarded shock produces three on-chain records that share the origin transaction hash:

| Stage | Where | Record |
|---|---|---|
| Origin | Base Sepolia | the shock transaction and its block `timestampMs` |
| Reactive | Lasna | `ReferenceForwarded(seq, tick, move, originBlock, originTimestampMs, originTxHash)` in the `react()` tx |
| Destination | Unichain Sepolia | `ReferenceUpdated(seq, …, originTxHash, reactiveBlock, reactiveTimestamp, destTimestamp, loopLatencyMs)` in the callback tx |

`scripts/src/bench.ts` fires the shocks, polls all three chains every 100 ms, and records two clocks. The **chain clock** uses block timestamps (Base in ms, Unichain in s). The **observer clock** is one process and one wall clock, which includes how long public RPC nodes take to serve new data.

| 40 testnet loops | p50 | p95 | max |
|---|---:|---:|---:|
| **On-chain: Base block time → Unichain callback block time** | **1,800 ms** | **2,600 ms** | 2,600 ms |
| Observer: Base receipt seen → Unichain `ReferenceUpdated` seen | 4,044 ms | 4,563 ms | 4,950 ms |
| Observer: Base receipt seen → Lasna `ReferenceForwarded` seen | 1,835 ms | 2,167 ms | 2,808 ms |

**What it did to a real arbitrageur.** We ran two races of 12 shocks each, with the same bot trading both Unichain pools. In run A the bot reacted immediately: its swaps landed after the callback and paid the surge, so it lost 348 pUSD on the shielded pool and made 284 pUSD on the control pool. In run B it reacted 3 s late: it made 8 pUSD on the shielded pool against 216 pUSD on the control pool. Full method and caveats: **[LATENCY.md](LATENCY.md)**.

## Reproduce

Prerequisites: Foundry ≥ 1.5, Node 22, `jq`, `bc`.

```bash
git clone https://github.com/Akinbola247/parallax-reactive && cd parallax-reactive
git submodule update --init          # forge-std, v4-core, v4-periphery, solmate, reactive-lib-omni (pinned)
cd contracts && forge test           # 56 tests
```

### Rehearse the whole loop on forks (no funds needed)

```bash
anvil --fork-url https://sepolia.base.org       --port 18545 &
anvil --fork-url https://sepolia.unichain.org   --port 18546 &
anvil --fork-url https://lasna-rpc.rnk.dev/     --port 18547 &
# fund the three wallets on the forks with anvil_setBalance, then:
BASE_RPC=http://127.0.0.1:18545 UNI_RPC=http://127.0.0.1:18546 LASNA_RPC=http://127.0.0.1:18547 MIN_LREACT=0 ./scripts/deploy-all.sh
cd scripts && npm ci
PARALLAX_NETWORK=fork PARALLAX_DEPLOYMENTS=testnet npm run relay-local   # emulates Reactive between the forks
PARALLAX_NETWORK=fork PARALLAX_DEPLOYMENTS=testnet npm run shock -- --ticks 200 --dir up
```

`relay-local` is for rehearsal only. It calls `react()` while impersonating the system contract and delivers the callback while impersonating the proxy. None of the reported numbers come from it.

### Testnet

`.env` at the repo root (gitignored):

```bash
DEPLOYER_PK=0x…   # deploys everything, needs Base Sepolia + Unichain Sepolia ETH
SHOCK_PK=0x…      # moves the reference price on Base Sepolia
ARB_PK=0x…        # arbitrage bot on Unichain Sepolia
```

```bash
./scripts/deploy-all.sh                 # Base pool → lREACT via faucet → Lasna diamond → Unichain hook → connect
cd scripts
npm run shock -- --ticks 150 --dir up   # one shock; prints explorer links
npm run arb-bot                         # arbitrageur racing both Unichain pools
npm run bench -- --n 40 --label latency # latency benchmark → data/bench-testnet-latency-*.json
npm run bench -- --n 20 --with-arb --label arb
npm run report -- --in ../data/bench-testnet-latency-latest.json --arb ../data/bench-testnet-arb-latest.json
```

Web: `cd web && npm ci && npm run dev`. The site reads the chains through public RPC endpoints and ships with the committed benchmark run for replay. `scripts/publish-pages.sh` publishes it to the `gh-pages` branch. Workflow files for Actions-based Pages and CI are in `ci/`; see `ci/README.md`.

## Tests

`forge test`: 56 tests across 6 suites.

- `ShieldMath.t.sol`: fee curve and decay, with unit tests and fuzzing (bounds, monotonic in gap and time, symmetry, orientation, validation)
- `HookDiamond.t.sol`: a real v4 `PoolManager`. Covers mined address flags, selector routing through the diamond, rejection of static-fee pools, `onlyPoolManager`, callback authentication (direct caller, foreign reactive contract), stale-sequence handling, decay by timestamp rather than blocks and immune to cross-chain clock skew, pause, owner-only config, facet upgrade, and shielded vs control economics
- `ReactiveDiamond.t.sol`: a mocked Omni system contract at `0x8888…`. Covers subscription from the constructor (the diamond is the subscriber), `onlySystem`, payload layout with the reserved first argument, threshold, filters, inverted pools, the origin clock (fuzzed), `pay` and `coverDebt`
- `Faucet.t.sol`: drip amounts, cooldown measured by timestamp rather than blocks, empty faucet, minter-only mint
- `FullLoop.t.sol`: a real v4 `Swap` log → `react()` → proxy injection → hook → fee on the next arbitrage, including reversals and a callback gas budget check

## Known limitations

- **The window is real.** An arbitrageur who lands a Unichain transaction before the callback pays the base fee. Parallax protects LPs against everyone slower than the loop. The measured window is in LATENCY.md.
- **Origin time is derived.** `originTimestampMs` comes from the Base block number on a fixed 200 ms cadence and a deploy-time anchor (`setClock` re-anchors it). If Base changes its block time, the owner must re-anchor. The fee decay does not depend on it: decay runs from the callback's Unichain timestamp.
- **One reference, one pair.** The hook stores a single reference. Several pairs would need a map from pool to reference.
- **Testnet liquidity is ours.** Tokens and pools are minted by the deployer. The economics are demonstrated, not market-tested.
- **Trusted owner.** Config and facet upgrades are owner-only, with no timelock.

## Roadmap

- Per-pool references and several origin venues (median, or the venue with the most volume)
- Price the window: a small pre-emptive surge while a Base move is observed but the callback has not yet landed (requires a faster path, e.g. Base → Unichain directly)
- Return the surge to LPs as a donation instead of a fee, so it can go to in-range liquidity only
- Timelocked governance for the shield config

## License

MIT
