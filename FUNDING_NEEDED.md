# Parallax — funding needed (testnet only)

Checked 2026-11-27: all three Parallax wallets hold **0** on Ethereum Sepolia, Base Sepolia, Unichain Sepolia and Reactive Lasna.
Every faucet we know of for these chains needs a CAPTCHA, a login, or a mainnet balance, so the agent did not try them.
Local development and tests run on anvil in the meantime, so nothing else is blocked.

## Minimum ask (deployer wallet only; the agent funds the other two wallets from it)

| Chain | Chain ID | Address | Amount | Used for |
|---|---|---|---|---|
| **Base Sepolia** | 84532 | `0x6f5aB0EC5755b025978087D45F6c842B61eAD24A` | **0.3 ETH** | Origin pool and tokens on Base, swaps that cause price shocks, plus **0.2 ETH sent to the official Reactive faucet** (`0x2afaFD298b23b62760711756088F75B7409f5967` on Base Sepolia, 1 ETH = 100 lREACT), which yields about 20 lREACT. Lasna gas costs 100 gwei, so deployment takes about 0.6 lREACT and each forwarded shock about 0.04 lREACT |
| **Unichain Sepolia** | 1301 | `0x6f5aB0EC5755b025978087D45F6c842B61eAD24A` | **0.2 ETH** | Diamond hook, two pools, liquidity, prepaid callback balance, arbitrage-bot swaps |

**Alternative:** send **≥ 0.6 Ethereum Sepolia ETH** (chain 11155111) to the same deployer address. The agent can then bridge it to Base Sepolia and Unichain Sepolia through the official OP-stack bridges, and to Lasna through the Sepolia Reactive faucet (`0x9b9BB25f1A81078C544C829c5EB7822d747Cf434`). This route adds bridge delay of roughly 1 to 3 minutes per deposit.

Faucets that work with a browser login or CAPTCHA:
- Base Sepolia: https://portal.cdp.coinbase.com/products/faucet, https://www.alchemy.com/faucets/base-sepolia
- Unichain Sepolia: https://faucet.quicknode.com/unichain/sepolia, https://www.alchemy.com/faucets/unichain-sepolia
- Ethereum Sepolia: https://cloud.google.com/application/web3/faucet/ethereum/sepolia, https://sepolia-faucet.pk910.de (PoW)

Other wallets (the deployer funds them, so they need nothing directly):
- `0xDCf1f0f3aD0ad116ca1CDEda7095338dDF0C0964` (shock trader, Base Sepolia)
- `0x167f8b68De0bF60dfe8d1cD6B22390bE8B168cfc` (arbitrage bot, Unichain Sepolia)

## Estimated use (measured gas prices on 2026-11-27)
- Lasna: 100 gwei gas. Deploying the reactive diamond uses about 0.6 lREACT. Each reactive transaction with a callback (about 400k gas including the 100k surcharge) costs about 0.04 lREACT. A benchmark of more than 60 shocks plus the demo comes to about 4 to 6 lREACT.
- Base Sepolia and Unichain Sepolia: gas costs 0.006 gwei and 0.0015 gwei, so even hundreds of transactions cost less than 0.01 ETH. Most of the ETH asked for goes to the lREACT faucet and to prepaid callback balances.
