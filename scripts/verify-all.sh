#!/usr/bin/env bash
# Source verification without paid API keys: Blockscout (Base Sepolia, Unichain Sepolia)
# and Sourcify (Lasna, as recommended by the Reactive docs).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/contracts"
D=deployments
v() { # chain verifier url address contract [args]
  local chain=$1 verifier=$2 url=$3 addr=$4 name=$5 args=${6:-}
  # solc per compilation unit: Unichain/Base scripts pin 0.8.26 (v4), Lasna needs >= 0.8.29 (reactive-lib-omni)
  local solc=0.8.26; [ "$chain" = "5318007" ] && solc=0.8.30
  echo "== $name @ $addr ($chain)"
  if [ -n "$url" ]; then
    forge verify-contract --chain $chain --compiler-version $solc --verifier $verifier --verifier-url "$url" $addr "$name" ${args:+--constructor-args $args} --watch 2>&1 | tail -2
  else
    forge verify-contract --chain $chain --compiler-version $solc --verifier $verifier $addr "$name" ${args:+--constructor-args $args} 2>&1 | tail -2
  fi
}
UNI_BS=https://unichain-sepolia.blockscout.com/api/
BASE_BS=https://base-sepolia.blockscout.com/api/
DEPLOYER=$(jq -r '.deployer // empty' $D/unichain-sepolia.json)

# Unichain Sepolia facets (no constructor args)
for k in diamondCutFacet:src/diamond/facets/DiamondCutFacet.sol:DiamondCutFacet \
         diamondLoupeFacet:src/diamond/facets/DiamondLoupeFacet.sol:DiamondLoupeFacet \
         ownershipFacet:src/diamond/facets/OwnershipFacet.sol:OwnershipFacet \
         hookFacet:src/hook/facets/HookFacet.sol:HookFacet \
         shieldConfigFacet:src/hook/facets/ShieldConfigFacet.sol:ShieldConfigFacet \
         callbackReceiverFacet:src/hook/facets/CallbackReceiverFacet.sol:CallbackReceiverFacet \
         telemetryFacet:src/hook/facets/TelemetryFacet.sol:TelemetryFacet \
         init:src/hook/ParallaxHookInit.sol:ParallaxHookInit; do
  key=${k%%:*}; name=${k#*:}
  v 1301 blockscout $UNI_BS $(jq -r .$key $D/unichain-sepolia.json) "$name"
done
# Lasna facets via Sourcify
for k in diamondCutFacet:src/diamond/facets/DiamondCutFacet.sol:DiamondCutFacet \
         diamondLoupeFacet:src/diamond/facets/DiamondLoupeFacet.sol:DiamondLoupeFacet \
         ownershipFacet:src/diamond/facets/OwnershipFacet.sol:OwnershipFacet \
         reactFacet:src/reactive/facets/ReactFacet.sol:ReactFacet \
         reactiveConfigFacet:src/reactive/facets/ReactiveConfigFacet.sol:ReactiveConfigFacet \
         init:src/reactive/ParallaxReactiveInit.sol:ParallaxReactiveInit; do
  key=${k%%:*}; name=${k#*:}
  v 5318007 sourcify "" $(jq -r .$key $D/lasna.json) "$name"
done
# Tokens (constructor args: name, symbol, minter)
DEP=0x6f5aB0EC5755b025978087D45F6c842B61eAD24A
for c in "84532 $BASE_BS base-sepolia" "1301 $UNI_BS unichain-sepolia"; do
  set -- $c
  v $1 blockscout $2 $(jq -r .pETH $D/$3.json) src/tokens/ParallaxToken.sol:ParallaxToken $(cast abi-encode "f(string,string,address)" "Parallax ETH" pETH $DEP)
  v $1 blockscout $2 $(jq -r .pUSD $D/$3.json) src/tokens/ParallaxToken.sol:ParallaxToken $(cast abi-encode "f(string,string,address)" "Parallax USD" pUSD $DEP)
done
# Diamonds: constructor args (owner, cuts, init, calldata) recovered from the creation tx
forge verify-contract --chain 5318007 --compiler-version 0.8.30 --verifier sourcify $(jq -r .diamond $D/lasna.json) src/diamond/Diamond.sol:Diamond \
  --guess-constructor-args --rpc-url https://lasna-rpc.rnk.dev/ 2>&1 | tail -2
forge verify-contract --chain 1301 --compiler-version 0.8.26 --verifier blockscout --verifier-url $UNI_BS $(jq -r .hook $D/unichain-sepolia.json) src/diamond/Diamond.sol:Diamond \
  --guess-constructor-args --rpc-url https://sepolia.unichain.org --watch 2>&1 | tail -2
