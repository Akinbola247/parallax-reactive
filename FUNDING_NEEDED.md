# Parallax: funding status

**No more funding is needed.** On 2026-11-27 the deployer received Ethereum Sepolia ETH. We bridged it with the official OP-stack bridges to Base Sepolia and Unichain Sepolia, and with the official Reactive faucet to Lasna (1 ETH = 100 lREACT). Everything is deployed and the benchmarks have run.

Balances on 2026-11-28 after deployment and 64 benchmark loops:

| Wallet / contract | Chain | Balance |
|---|---|---|
| Deployer `0x6f5aB0EC5755b025978087D45F6c842B61eAD24A` | Ethereum Sepolia | ~0.06 ETH |
| Deployer | Base Sepolia | ~0.0095 ETH |
| Deployer | Unichain Sepolia | ~0.0075 ETH |
| Deployer | Lasna | ~0.07 lREACT, plus ~5 lREACT pending from faucet request `0x265ce86a…552c` |
| Reactive diamond `0x2591…E4cd` | Lasna | ~0.82 lREACT, about 33 more loops at ~0.0245 lREACT per reactive transaction |
| Hook diamond callback reserves (callback proxy) | Unichain Sepolia | ~0.00198 ETH, thousands of callbacks |
| Shock trader `0xDCf1…0964` | Base Sepolia | ~0.0029 ETH |
| Arbitrage bot `0x167f…8cfc` | Unichain Sepolia | ~0.0030 ETH |

If the reactive diamond runs low, top it up from the deployer with `cast send 0x259195A8490e2738f50f48181e577C5Bb8B3E4cd --value 1ether --rpc-url https://lasna-rpc.rnk.dev/ --private-key $DEPLOYER_PK`, or send Sepolia ETH to the faucet `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` with `request(address)`.
