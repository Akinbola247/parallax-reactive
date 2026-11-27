// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "v4-core/test/utils/Deployers.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {LPFeeLibrary} from "v4-core/src/libraries/LPFeeLibrary.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {HookMiner} from "v4-periphery/test/shared/HookMiner.sol";

import {Diamond} from "../../src/diamond/Diamond.sol";
import {IDiamond} from "../../src/diamond/interfaces/IDiamond.sol";
import {DiamondCutFacet} from "../../src/diamond/facets/DiamondCutFacet.sol";
import {DiamondLoupeFacet} from "../../src/diamond/facets/DiamondLoupeFacet.sol";
import {OwnershipFacet} from "../../src/diamond/facets/OwnershipFacet.sol";
import {HookFacet} from "../../src/hook/facets/HookFacet.sol";
import {ShieldConfigFacet} from "../../src/hook/facets/ShieldConfigFacet.sol";
import {CallbackReceiverFacet} from "../../src/hook/facets/CallbackReceiverFacet.sol";
import {TelemetryFacet} from "../../src/hook/facets/TelemetryFacet.sol";
import {ParallaxHookInit} from "../../src/hook/ParallaxHookInit.sol";
import {LibShield} from "../../src/hook/libraries/LibShield.sol";
import {ParallaxCuts} from "../../src/deploy/ParallaxCuts.sol";
import {MockCallbackProxy} from "../mocks/MockCallbackProxy.sol";

/// @notice Combined ABI of the hook diamond for tests.
interface IParallaxHook {
    function owner() external view returns (address);
    function transferOwnership(address) external;
    function facetAddresses() external view returns (address[] memory);
    function facetAddress(bytes4) external view returns (address);
    function supportsInterface(bytes4) external view returns (bool);
    function diamondCut(IDiamond.FacetCut[] calldata, address, bytes calldata) external;

    function previewFee(PoolKey calldata key, bool zeroForOne)
        external
        view
        returns (uint24 fee, int24 gapTicks, bool toward, uint256 decay, int24 poolCanonicalTick);

    function setConfig(LibShield.Config calldata c) external;
    function setPaused(bool) external;
    function setPoolShielded(PoolId, bool) external;
    function setReactiveSender(address) external;
    function setCallbackProxy(address) external;
    function shieldConfig() external view returns (LibShield.Config memory);
    function poolShield(PoolId) external view returns (LibShield.PoolShield memory);

    function onReference(
        address rvmSender,
        uint64 seq,
        int24 tick,
        uint160 originSqrtPriceX96,
        uint64 originBlock,
        uint64 originTimestampMs,
        bytes32 originTxHash,
        uint64 reactiveBlock,
        uint64 reactiveTimestamp
    ) external;
    function pay(uint256) external;
    function coverDebt() external;
    function withdraw(address payable, uint256) external;

    function currentReference() external view returns (LibShield.Reference memory);
    function telemetry() external view returns (LibShield.Telemetry memory);
    function referenceAge() external view returns (uint256);
}

/// @notice Deploys a local PoolManager, two tokens, the Parallax hook diamond at a
///         mined CREATE2 address, a shielded pool and a control pool.
abstract contract HookFixture is Test, Deployers {
    using PoolIdLibrary for PoolKey;

    uint160 internal constant HOOK_FLAGS = uint160(Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG);
    uint256 internal constant ORIGIN_CHAIN = 84532;
    // 3000 quote per base
    int24 internal constant START_CANONICAL_TICK = 80067;
    // full-range liquidity worth ~1,000 pETH + ~3,000,000 pUSD at 3000
    uint256 internal constant LIQUIDITY = 54_772e18;

    address internal owner = makeAddr("owner");
    address internal reactiveSender = makeAddr("reactiveDiamond");

    MockERC20 internal pETH;
    MockERC20 internal pUSD;
    MockCallbackProxy internal proxy;
    IParallaxHook internal hook;
    PoolKey internal shieldedKey;
    PoolKey internal controlKey;
    bool internal baseIsCurrency0;

    function defaultConfig() internal pure returns (LibShield.Config memory) {
        return LibShield.Config({
            baseFee: 500, // 5 bps
            maxFee: 100_000, // 10%
            deadbandTicks: 5,
            captureBps: 9000,
            halfLifeMs: 20_000,
            paused: false
        });
    }

    function _setUpHook() internal {
        deployFreshManagerAndRouters();
        proxy = new MockCallbackProxy();

        pETH = new MockERC20("Parallax ETH", "pETH", 18);
        pUSD = new MockERC20("Parallax USD", "pUSD", 18);
        pETH.mint(address(this), 1e30);
        pUSD.mint(address(this), 1e30);
        address[2] memory spenders = [address(swapRouter), address(modifyLiquidityRouter)];
        for (uint256 i; i < 2; ++i) {
            pETH.approve(spenders[i], type(uint256).max);
            pUSD.approve(spenders[i], type(uint256).max);
        }
        baseIsCurrency0 = address(pETH) < address(pUSD);
        (currency0, currency1) = baseIsCurrency0
            ? (Currency.wrap(address(pETH)), Currency.wrap(address(pUSD)))
            : (Currency.wrap(address(pUSD)), Currency.wrap(address(pETH)));

        hook = IParallaxHook(_deployHookDiamond());

        int24 poolTick = baseIsCurrency0 ? START_CANONICAL_TICK : -START_CANONICAL_TICK;
        uint160 sqrtPrice = TickMath.getSqrtPriceAtTick(poolTick);
        shieldedKey = PoolKey(currency0, currency1, LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, IHooks(address(hook)));
        controlKey = PoolKey(currency0, currency1, LPFeeLibrary.DYNAMIC_FEE_FLAG, 10, IHooks(address(hook)));
        manager.initialize(shieldedKey, sqrtPrice);
        manager.initialize(controlKey, sqrtPrice);
        vm.prank(owner);
        hook.setPoolShielded(controlKey.toId(), false);

        _addFullRange(shieldedKey, LIQUIDITY); // identical depth in both pools
        _addFullRange(controlKey, LIQUIDITY);
    }

    function _deployHookDiamond() internal returns (address) {
        ParallaxCuts.CoreFacets memory core = ParallaxCuts.CoreFacets(
            address(new DiamondCutFacet()), address(new DiamondLoupeFacet()), address(new OwnershipFacet())
        );
        ParallaxCuts.HookFacets memory f = ParallaxCuts.HookFacets(
            address(new HookFacet()),
            address(new ShieldConfigFacet()),
            address(new CallbackReceiverFacet()),
            address(new TelemetryFacet())
        );
        IDiamond.FacetCut[] memory cuts = ParallaxCuts.hookCuts(core, f);
        ParallaxHookInit init = new ParallaxHookInit();
        bytes memory initData = abi.encodeCall(
            ParallaxHookInit.init,
            (
                ParallaxHookInit.InitArgs({
                    poolManager: address(manager),
                    callbackProxy: address(proxy),
                    reactiveSender: reactiveSender,
                    baseToken: address(pETH),
                    originChainId: ORIGIN_CHAIN,
                    config: defaultConfig()
                })
            )
        );
        bytes memory args = abi.encode(owner, cuts, address(init), initData);
        (address predicted, bytes32 salt) = HookMiner.find(address(this), HOOK_FLAGS, type(Diamond).creationCode, args);
        Diamond d = new Diamond{salt: salt}(owner, cuts, address(init), initData);
        require(address(d) == predicted, "mined address mismatch");
        return address(d);
    }

    function _addFullRange(PoolKey memory key, uint256 liquidity) internal {
        int24 ts = key.tickSpacing;
        modifyLiquidityRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: TickMath.minUsableTick(ts),
                tickUpper: TickMath.maxUsableTick(ts),
                liquidityDelta: int256(liquidity),
                salt: 0
            }),
            ZERO_BYTES
        );
    }

    // ------------------------------------------------------------ helpers

    function _canonicalTick(PoolKey memory key) internal view returns (int24) {
        (, int24 t,,) = _slot0(key);
        return baseIsCurrency0 ? t : -t;
    }

    function _slot0(PoolKey memory key) internal view returns (uint160, int24, uint24, uint24) {
        return StateLibraryView.getSlot0(manager, key.toId());
    }

    /// @notice Delivers a reference update exactly as the callback proxy would.
    function _deliver(uint64 seq, int24 canonicalTick, uint64 originTimestampMs) internal returns (bool ok) {
        bytes memory payload = abi.encodeCall(
            IParallaxHook.onReference,
            (
                address(0),
                seq,
                canonicalTick,
                TickMath.getSqrtPriceAtTick(baseIsCurrency0 ? canonicalTick : -canonicalTick),
                uint64(1000 + seq),
                originTimestampMs,
                keccak256(abi.encode(seq)),
                uint64(2000 + seq),
                uint64(block.timestamp)
            )
        );
        (ok,) = proxy.deliver(address(hook), reactiveSender, payload, 1_000_000);
    }

    /// @notice Swap direction that buys the base asset (pushes canonical price up).
    function _buyBaseZeroForOne() internal view returns (bool) {
        // buying base = paying quote. If base is currency0, quote is currency1 -> oneForZero.
        return !baseIsCurrency0;
    }

    function _swapExactIn(PoolKey memory key, bool zeroForOne, uint256 amountIn) internal returns (BalanceDelta) {
        return swapRouter.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );
    }
}

import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";

library StateLibraryView {
    function getSlot0(IPoolManager m, PoolId id) internal view returns (uint160, int24, uint24, uint24) {
        return StateLibrary.getSlot0(m, id);
    }
}
