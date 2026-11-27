// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {ModifyLiquidityParams} from "v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "v4-core/src/test/PoolModifyLiquidityTest.sol";
import {ParallaxToken} from "../src/tokens/ParallaxToken.sol";
import {ParallaxScriptBase} from "./Base.s.sol";

/// @notice Base Sepolia: test tokens + the vanilla Uniswap v4 reference pool.
/// forge script script/DeployOrigin.s.sol --rpc-url base_sepolia --broadcast
contract DeployOrigin is ParallaxScriptBase {
    using PoolIdLibrary for PoolKey;

    uint24 internal constant REF_FEE = 500; // 0.05% static fee, no hook
    int24 internal constant REF_TICK_SPACING = 10;
    uint256 internal constant LIQUIDITY = 5_477e18; // ~100 pETH + ~300k pUSD full range

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(pk);
        address shockTrader = vm.envAddress("SHOCK_ADDRESS");
        address arbBot = vm.envAddress("ARB_ADDRESS");
        address poolManager = vm.envOr("POOL_MANAGER", BASE_POOL_MANAGER);
        address modifyLiquidity = vm.envOr("MODIFY_LIQUIDITY_ROUTER", BASE_MODIFY_LIQUIDITY);

        vm.startBroadcast(pk);
        ParallaxToken pETH = new ParallaxToken("Parallax ETH", "pETH", deployer);
        ParallaxToken pUSD = new ParallaxToken("Parallax USD", "pUSD", deployer);
        pETH.mint(deployer, 10_000e18);
        pUSD.mint(deployer, 30_000_000e18);
        pETH.mint(shockTrader, 10_000e18);
        pUSD.mint(shockTrader, 30_000_000e18);
        pETH.mint(arbBot, 10_000e18);
        pUSD.mint(arbBot, 30_000_000e18);

        bool baseIsCurrency0 = address(pETH) < address(pUSD);
        (Currency c0, Currency c1) = baseIsCurrency0
            ? (Currency.wrap(address(pETH)), Currency.wrap(address(pUSD)))
            : (Currency.wrap(address(pUSD)), Currency.wrap(address(pETH)));
        PoolKey memory key = PoolKey(c0, c1, REF_FEE, REF_TICK_SPACING, IHooks(address(0)));
        int24 tick = baseIsCurrency0 ? START_CANONICAL_TICK : -START_CANONICAL_TICK;
        IPoolManager(poolManager).initialize(key, TickMath.getSqrtPriceAtTick(tick));

        pETH.approve(modifyLiquidity, type(uint256).max);
        pUSD.approve(modifyLiquidity, type(uint256).max);
        PoolModifyLiquidityTest(modifyLiquidity).modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: TickMath.minUsableTick(REF_TICK_SPACING),
                tickUpper: TickMath.maxUsableTick(REF_TICK_SPACING),
                liquidityDelta: int256(LIQUIDITY),
                salt: 0
            }),
            ""
        );
        vm.stopBroadcast();

        PoolId id = key.toId();
        string memory o = "origin";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "poolManager", poolManager);
        vm.serializeAddress(o, "pETH", address(pETH));
        vm.serializeAddress(o, "pUSD", address(pUSD));
        vm.serializeBool(o, "baseIsCurrency0", baseIsCurrency0);
        vm.serializeUint(o, "fee", REF_FEE);
        vm.serializeInt(o, "tickSpacing", REF_TICK_SPACING);
        vm.serializeUint(o, "deployBlock", block.number);
        string memory json = vm.serializeBytes32(o, "poolId", PoolId.unwrap(id));
        vm.writeJson(json, _deploymentsPath(vm.envOr("ORIGIN_OUT", string("base-sepolia"))));
        console2.log("pETH", address(pETH));
        console2.log("pUSD", address(pUSD));
        console2.logBytes32(PoolId.unwrap(id));
    }
}
