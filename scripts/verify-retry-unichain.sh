#!/usr/bin/env bash
cd /Users/apple/Desktop/multihack/parallax/contracts
U=https://unichain-sepolia.blockscout.com/api/; D=deployments/unichain-sepolia.json
ARGS=${HOOK_CONSTRUCTOR_ARGS:?set HOOK_CONSTRUCTOR_ARGS (constructor calldata recovered from the CREATE2 tx)}; DEP=0x6f5aB0EC5755b025978087D45F6c842B61eAD24A
status(){ curl -s https://unichain-sepolia.blockscout.com/api/v2/smart-contracts/$1 | python3 -c 'import json,sys
try: print(json.load(sys.stdin).get("is_verified"))
except Exception: print("err")'; }
run(){
  for attempt in 1 2 3; do
    [ "$(status $1)" = "True" ] && { echo "$2 $1 verified"; return; }
    sleep 75
    if [ -n "${3:-}" ]; then
      forge verify-contract --chain 1301 --compiler-version 0.8.26 --verifier blockscout --verifier-url $U --skip-is-verified-check $1 "$2" --constructor-args $3 > /dev/null 2>&1
    else
      forge verify-contract --chain 1301 --compiler-version 0.8.26 --verifier blockscout --verifier-url $U --skip-is-verified-check $1 "$2" > /dev/null 2>&1
    fi
    sleep 45
  done
  echo "$2 $1 $(status $1)"
}
run $(jq -r .hook $D) src/diamond/Diamond.sol:Diamond $ARGS
run $(jq -r .ownershipFacet $D) src/diamond/facets/OwnershipFacet.sol:OwnershipFacet
run $(jq -r .shieldConfigFacet $D) src/hook/facets/ShieldConfigFacet.sol:ShieldConfigFacet
run $(jq -r .callbackReceiverFacet $D) src/hook/facets/CallbackReceiverFacet.sol:CallbackReceiverFacet
run $(jq -r .telemetryFacet $D) src/hook/facets/TelemetryFacet.sol:TelemetryFacet
run $(jq -r .pETH $D) src/tokens/ParallaxToken.sol:ParallaxToken $(cast abi-encode "f(string,string,address)" "Parallax ETH" pETH $DEP)
run $(jq -r .pUSD $D) src/tokens/ParallaxToken.sol:ParallaxToken $(cast abi-encode "f(string,string,address)" "Parallax USD" pUSD $DEP)
