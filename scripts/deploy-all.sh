#!/usr/bin/env bash
# One-shot testnet deployment of the full Parallax loop. Idempotent: each step is
# skipped when its deployments/*.json already exists.
#
#   Base Sepolia      tokens + vanilla v4 reference pool          (DeployOrigin)
#   Lasna             lREACT via the official faucet, reactive diamond (DeployReactive)
#   Unichain Sepolia  tokens + hook diamond (mined CREATE2) + pools   (DeployHook)
#   Lasna             point the reactive diamond at the hook          (ConnectReactive)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/contracts"
set -a; source "$ROOT/.env"; set +a

BASE_RPC=${BASE_RPC:-https://sepolia.base.org}
UNI_RPC=${UNI_RPC:-https://sepolia.unichain.org}
LASNA_RPC=${LASNA_RPC:-https://lasna-rpc.rnk.dev/}
BASE_FAUCET=0x2afaFD298b23b62760711756088F75B7409f5967
DEPLOYER=$(cast wallet address --private-key "$DEPLOYER_PK")
export SHOCK_ADDRESS=$(cast wallet address --private-key "$SHOCK_PK")
export ARB_ADDRESS=$(cast wallet address --private-key "$ARB_PK")
D=deployments

bal() { cast balance "$1" --rpc-url "$2" -e; }
echo "deployer $DEPLOYER"
echo "  base $(bal $DEPLOYER $BASE_RPC)  unichain $(bal $DEPLOYER $UNI_RPC)  lasna $(bal $DEPLOYER $LASNA_RPC)"

# 1. Base Sepolia origin -------------------------------------------------------
if [ ! -f $D/base-sepolia.json ]; then
  forge script script/DeployOrigin.s.sol --rpc-url "$BASE_RPC" --broadcast --slow
fi
POOL_ID=$(jq -r .poolId $D/base-sepolia.json)
BASE_IS_C0=$(jq -r .baseIsCurrency0 $D/base-sepolia.json)

# 2. lREACT for Lasna ------------------------------------------------------------
LREACT=$(bal $DEPLOYER $LASNA_RPC)
if [ "$(echo "$LREACT < ${MIN_LREACT:-3}" | bc -l)" = "1" ]; then
  echo "requesting lREACT: ${LREACT_BRIDGE_ETH:-0.2ether} Base Sepolia ETH -> faucet"
  cast send $BASE_FAUCET "request(address)" $DEPLOYER --value "${LREACT_BRIDGE_ETH:-0.2ether}" \
    --private-key "$DEPLOYER_PK" --rpc-url "$BASE_RPC" >/dev/null
  for i in $(seq 1 120); do
    sleep 5
    NEW=$(bal $DEPLOYER $LASNA_RPC)
    if [ "$(echo "$NEW > $LREACT" | bc -l)" = "1" ]; then echo "lREACT balance $NEW"; break; fi
  done
fi

# 3. Reactive diamond on Lasna ---------------------------------------------------
if [ ! -f $D/lasna.json ]; then
  read -r ANCHOR_BLOCK ANCHOR_MS < <(cast rpc eth_getBlockByNumber latest false --rpc-url "$BASE_RPC" |
    python3 -c "import json,sys;b=json.load(sys.stdin);print(int(b['number'],16), int(b.get('timestampMs') or hex(int(b['timestamp'],16)*1000),16))")
  echo "origin clock anchor: block $ANCHOR_BLOCK = $ANCHOR_MS ms"
  ORIGIN_POOL_ID=$POOL_ID ORIGIN_BASE_IS_CURRENCY0=$BASE_IS_C0 CLOCK_ANCHOR_BLOCK=$ANCHOR_BLOCK CLOCK_ANCHOR_MS=$ANCHOR_MS \
  REACTIVE_FUNDING_WEI=${REACTIVE_FUNDING_WEI:-2000000000000000000} \
    forge script script/DeployReactive.s.sol:DeployReactive --rpc-url "$LASNA_RPC" --broadcast --slow
fi
REACTIVE=$(jq -r .diamond $D/lasna.json)

# 4. Hook diamond + pools on Unichain Sepolia --------------------------------------
if [ ! -f $D/unichain-sepolia.json ]; then
  REACTIVE_DIAMOND=$REACTIVE forge script script/DeployHook.s.sol --rpc-url "$UNI_RPC" --broadcast --slow
fi
HOOK=$(jq -r .hook $D/unichain-sepolia.json)

# 5. Connect -------------------------------------------------------------------------
DEST=$(cast call $REACTIVE "reactiveConfig()((uint256,address,bytes32,bool),(uint256,address,uint64),(uint64,uint64,uint32),uint24,bool,bool)" --rpc-url "$LASNA_RPC" | sed -n 2p)
if ! echo "$DEST" | grep -qi "${HOOK:2}"; then
  REACTIVE_DIAMOND=$REACTIVE DEST_HOOK=$HOOK forge script script/DeployReactive.s.sol:ConnectReactive --rpc-url "$LASNA_RPC" --broadcast --slow
fi

# 6. Gas for the demo wallets ---------------------------------------------------------
[ "$(echo "$(bal $SHOCK_ADDRESS $BASE_RPC) < 0.005" | bc -l)" = "1" ] && cast send $SHOCK_ADDRESS --value ${SHOCK_GAS:-0.02ether} --private-key "$DEPLOYER_PK" --rpc-url "$BASE_RPC" >/dev/null
[ "$(echo "$(bal $ARB_ADDRESS $UNI_RPC) < 0.005" | bc -l)" = "1" ] && cast send $ARB_ADDRESS --value ${ARB_GAS:-0.02ether} --private-key "$DEPLOYER_PK" --rpc-url "$UNI_RPC" >/dev/null

cd "$ROOT/scripts" && npx tsx src/export-web.ts
echo "origin pool $POOL_ID"
echo "reactive    $REACTIVE"
echo "hook        $HOOK"
