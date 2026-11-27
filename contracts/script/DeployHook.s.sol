// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {LPFeeLibrary} from "v4-core/src/libraries/LPFeeLibrary.sol";
import {ModifyLiquidityParams} from "v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "v4-core/src/test/PoolModifyLiquidityTest.sol";
import {HookMiner} from "v4-periphery/test/shared/HookMiner.sol";

import {Diamond} from "../src/diamond/Diamond.sol";
import {IDiamond} from "../src/diamond/interfaces/IDiamond.sol";
import {DiamondCutFacet} from "../src/diamond/facets/DiamondCutFacet.sol";
import {DiamondLoupeFacet} from "../src/diamond/facets/DiamondLoupeFacet.sol";
import {OwnershipFacet} from "../src/diamond/facets/OwnershipFacet.sol";
import {HookFacet} from "../src/hook/facets/HookFacet.sol";
import {ShieldConfigFacet} from "../src/hook/facets/ShieldConfigFacet.sol";
import {CallbackReceiverFacet} from "../src/hook/facets/CallbackReceiverFacet.sol";
import {TelemetryFacet} from "../src/hook/facets/TelemetryFacet.sol";
import {ParallaxHookInit} from "../src/hook/ParallaxHookInit.sol";
import {LibShield} from "../src/hook/libraries/LibShield.sol";
import {ParallaxCuts} from "../src/deploy/ParallaxCuts.sol";
import {ParallaxToken} from "../src/tokens/ParallaxToken.sol";
import {ParallaxScriptBase} from "./Base.s.sol";

interface IDepositTo {
    function depositTo(address) external payable;
}

/// @notice Unichain Sepolia: test tokens, the hook diamond at a mined CREATE2
///         address, a shielded pool and a control pool with identical liquidity.
/// env: DEPLOYER_PK, ARB_ADDRESS, REACTIVE_DIAMOND, [CALLBACK_FUNDING_WEI]
contract DeployHook is ParallaxScriptBase {
    using PoolIdLibrary for PoolKey;

    uint160 internal constant FLAGS = uint160(Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG);
    uint256 internal constant LIQUIDITY = 5_477e18; // ~100 pETH + ~300k pUSD per pool
    int24 internal constant SHIELDED_TS = 60;
    int24 internal constant CONTROL_TS = 10;

    struct Out {
        ParallaxToken pETH;
        ParallaxToken pUSD;
        ParallaxCuts.CoreFacets core;
        ParallaxCuts.HookFacets facets;
        address init;
        address hook;
        bytes32 salt;
        PoolKey shielded;
        PoolKey control;
        bool baseIsCurrency0;
    }

    function config() internal view returns (LibShield.Config memory) {
        return LibShield.Config({
            baseFee: uint24(vm.envOr("BASE_FEE", uint256(500))), // 0.05%
            maxFee: uint24(vm.envOr("MAX_FEE", uint256(100_000))), // 10%
            deadbandTicks: uint24(vm.envOr("DEADBAND_TICKS", uint256(5))),
            captureBps: uint16(vm.envOr("CAPTURE_BPS", uint256(9000))),
            halfLifeMs: uint32(vm.envOr("HALF_LIFE_MS", uint256(20_000))),
            paused: false
        });
    }

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(pk);
        address poolManager = vm.envOr("POOL_MANAGER", UNI_POOL_MANAGER);
        address callbackProxy = vm.envOr("CALLBACK_PROXY", UNI_CALLBACK_PROXY);
        address modifyLiquidity = vm.envOr("MODIFY_LIQUIDITY_ROUTER", UNI_MODIFY_LIQUIDITY);
        Out memory o;

        vm.startBroadcast(pk);
        o.pETH = new ParallaxToken("Parallax ETH", "pETH", deployer);
        o.pUSD = new ParallaxToken("Parallax USD", "pUSD", deployer);
        o.pETH.mint(deployer, 10_000e18);
        o.pUSD.mint(deployer, 30_000_000e18);
        o.pETH.mint(vm.envAddress("ARB_ADDRESS"), 10_000e18);
        o.pUSD.mint(vm.envAddress("ARB_ADDRESS"), 30_000_000e18);

        o.core = ParallaxCuts.CoreFacets(
            address(new DiamondCutFacet()), address(new DiamondLoupeFacet()), address(new OwnershipFacet())
        );
        o.facets = ParallaxCuts.HookFacets(
            address(new HookFacet()),
            address(new ShieldConfigFacet()),
            address(new CallbackReceiverFacet()),
            address(new TelemetryFacet())
        );
        o.init = address(new ParallaxHookInit());
        vm.stopBroadcast();

        IDiamond.FacetCut[] memory cuts = ParallaxCuts.hookCuts(o.core, o.facets);
        bytes memory initData = abi.encodeCall(
            ParallaxHookInit.init,
            (
                ParallaxHookInit.InitArgs({
                    poolManager: poolManager,
                    callbackProxy: callbackProxy,
                    reactiveSender: vm.envAddress("REACTIVE_DIAMOND"),
                    baseToken: address(o.pETH),
                    originChainId: vm.envOr("ORIGIN_CHAIN_ID", BASE_SEPOLIA),
                    config: config()
                })
            )
        );
        (address predicted, bytes32 salt) = HookMiner.find(
            CREATE2_DEPLOYER, FLAGS, type(Diamond).creationCode, abi.encode(deployer, cuts, o.init, initData)
        );
        o.salt = salt;

        vm.startBroadcast(pk);
        o.hook = address(new Diamond{salt: salt}(deployer, cuts, o.init, initData));
        require(o.hook == predicted, "hook address mismatch");

        o.baseIsCurrency0 = address(o.pETH) < address(o.pUSD);
        (Currency c0, Currency c1) = o.baseIsCurrency0
            ? (Currency.wrap(address(o.pETH)), Currency.wrap(address(o.pUSD)))
            : (Currency.wrap(address(o.pUSD)), Currency.wrap(address(o.pETH)));
        o.shielded = PoolKey(c0, c1, LPFeeLibrary.DYNAMIC_FEE_FLAG, SHIELDED_TS, IHooks(o.hook));
        o.control = PoolKey(c0, c1, LPFeeLibrary.DYNAMIC_FEE_FLAG, CONTROL_TS, IHooks(o.hook));
        uint160 sqrtPrice =
            TickMath.getSqrtPriceAtTick(o.baseIsCurrency0 ? START_CANONICAL_TICK : -START_CANONICAL_TICK);
        IPoolManager(poolManager).initialize(o.shielded, sqrtPrice);
        IPoolManager(poolManager).initialize(o.control, sqrtPrice);
        ShieldConfigFacet(o.hook).setPoolShielded(o.control.toId(), false);

        o.pETH.approve(modifyLiquidity, type(uint256).max);
        o.pUSD.approve(modifyLiquidity, type(uint256).max);
        _addFullRange(modifyLiquidity, o.shielded);
        _addFullRange(modifyLiquidity, o.control);

        uint256 funding = vm.envOr("CALLBACK_FUNDING_WEI", uint256(0.005 ether));
        if (funding > 0) IDepositTo(callbackProxy).depositTo{value: funding}(o.hook);
        vm.stopBroadcast();

        _write(o, poolManager, callbackProxy);
    }

    function _addFullRange(address router, PoolKey memory key) internal {
        PoolModifyLiquidityTest(router).modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: TickMath.minUsableTick(key.tickSpacing),
                tickUpper: TickMath.maxUsableTick(key.tickSpacing),
                liquidityDelta: int256(LIQUIDITY),
                salt: 0
            }),
            ""
        );
    }

    function _write(Out memory o, address poolManager, address callbackProxy) internal {
        string memory k = "hook";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "poolManager", poolManager);
        vm.serializeAddress(k, "callbackProxy", callbackProxy);
        vm.serializeAddress(k, "pETH", address(o.pETH));
        vm.serializeAddress(k, "pUSD", address(o.pUSD));
        vm.serializeAddress(k, "hook", o.hook);
        vm.serializeBytes32(k, "salt", o.salt);
        vm.serializeAddress(k, "diamondCutFacet", o.core.cut);
        vm.serializeAddress(k, "diamondLoupeFacet", o.core.loupe);
        vm.serializeAddress(k, "ownershipFacet", o.core.ownership);
        vm.serializeAddress(k, "hookFacet", o.facets.hook);
        vm.serializeAddress(k, "shieldConfigFacet", o.facets.config);
        vm.serializeAddress(k, "callbackReceiverFacet", o.facets.callback);
        vm.serializeAddress(k, "telemetryFacet", o.facets.telemetry);
        vm.serializeAddress(k, "init", o.init);
        vm.serializeBool(k, "baseIsCurrency0", o.baseIsCurrency0);
        vm.serializeBytes32(k, "shieldedPoolId", PoolId.unwrap(o.shielded.toId()));
        vm.serializeBytes32(k, "controlPoolId", PoolId.unwrap(o.control.toId()));
        vm.serializeInt(k, "shieldedTickSpacing", SHIELDED_TS);
        vm.serializeInt(k, "controlTickSpacing", CONTROL_TS);
        string memory json = vm.serializeUint(k, "deployBlock", block.number);
        vm.writeJson(json, _deploymentsPath(vm.envOr("HOOK_OUT", string("unichain-sepolia"))));
        console2.log("hook diamond", o.hook);
    }
}
