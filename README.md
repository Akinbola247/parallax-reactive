<p align="center">
  <img src="web/public/og.png" alt="Parallax" width="720">
</p>

# Parallax

**Parallax is a cross-chain LVR shield for Uniswap v4 LPs.** A reactive contract on Reactive Lasna watches a reference pool on Base Sepolia. Through a Reactive callback it updates a Uniswap v4 hook on Unichain Sepolia. While the local pool is stale, the hook charges arbitrage a surge fee about as large as the price gap, so the value goes to LPs instead of the first arbitrageur.

- **Live site:** https://akinbola247.github.io/parallax-reactive/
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
web/                           Next.js static export (GitHub Pages): live and replay dashboard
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
| Hook diamond | Unichain Sepolia (1301) | _pending deployment_ |
| Reactive diamond | Reactive Lasna (5318007) | _pending deployment_ |
| Reference pool (v4 PoolManager) | Base Sepolia (84532) | `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408`, pool id _pending_ |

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

_Filled in after the testnet benchmark: see the table in [LATENCY.md](LATENCY.md#sample-loops)._

## Latency

Every forwarded shock produces three on-chain records that share the origin transaction hash:

| Stage | Where | Record |
|---|---|---|
| Origin | Base Sepolia | the shock transaction and its block `timestampMs` |
| Reactive | Lasna | `ReferenceForwarded(seq, tick, move, originBlock, originTimestampMs, originTxHash)` in the `react()` tx |
| Destination | Unichain Sepolia | `ReferenceUpdated(seq, …, originTxHash, reactiveBlock, reactiveTimestamp, destTimestamp, loopLatencyMs)` in the callback tx |

`scripts/src/bench.ts` fires the shocks, polls all three chains every 100 ms, and records two clocks. The **observer clock** is one process and one wall clock, so it is not affected by skew between chains. The **chain clock** uses block timestamps: Base in milliseconds, Lasna and Unichain in whole seconds. Results and methodology: **[LATENCY.md](LATENCY.md)**.

## Reproduce

Prerequisites: Foundry ≥ 1.5, Node 22, `jq`, `bc`.

```bash
git clone https://github.com/Akinbola247/parallax-reactive && cd parallax-reactive
git submodule update --init          # forge-std, v4-core, v4-periphery, solmate, reactive-lib-omni (pinned)
cd contracts && forge test           # 53 tests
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

`forge test`: 53 tests across 5 suites.

- `ShieldMath.t.sol`: fee curve and decay, with unit tests and fuzzing (bounds, monotonic in gap and time, symmetry, orientation, validation)
- `HookDiamond.t.sol`: a real v4 `PoolManager`. Covers mined address flags, selector routing through the diamond, rejection of static-fee pools, `onlyPoolManager`, callback authentication (direct caller, foreign reactive contract), stale-sequence handling, decay by timestamp rather than blocks and immune to cross-chain clock skew, pause, owner-only config, facet upgrade, and shielded vs control economics
- `ReactiveDiamond.t.sol`: a mocked Omni system contract at `0x8888…`. Covers subscription from the constructor (the diamond is the subscriber), `onlySystem`, payload layout with the reserved first argument, threshold, filters, inverted pools, the origin clock (fuzzed), `pay` and `coverDebt`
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
