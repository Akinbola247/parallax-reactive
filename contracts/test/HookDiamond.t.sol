// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {HookFixture, IParallaxHook} from "./utils/HookFixture.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {BeforeSwapDelta} from "v4-core/src/types/BeforeSwapDelta.sol";
import {IDiamond} from "../src/diamond/interfaces/IDiamond.sol";
import {IDiamondLoupe} from "../src/diamond/interfaces/IDiamondLoupe.sol";
import {IDiamondCut} from "../src/diamond/interfaces/IDiamondCut.sol";
import {LibDiamond} from "../src/diamond/libraries/LibDiamond.sol";
import {HookFacet} from "../src/hook/facets/HookFacet.sol";
import {TelemetryFacet} from "../src/hook/facets/TelemetryFacet.sol";
import {CallbackReceiverFacet} from "../src/hook/facets/CallbackReceiverFacet.sol";
import {LibShield} from "../src/hook/libraries/LibShield.sol";
import {LibTelemetry} from "../src/hook/libraries/LibTelemetry.sol";

/// @notice Full Uniswap v4 path: PoolManager -> Diamond.fallback -> HookFacet.
contract HookDiamondTest is HookFixture {
    using PoolIdLibrary for PoolKey;

    function setUp() public {
        _setUpHook();
    }

    // ------------------------------------------------------------ wiring

    function test_addressCarriesExactlyTheHookFlags() public view {
        assertEq(uint160(address(hook)) & Hooks.ALL_HOOK_MASK, HOOK_FLAGS);
    }

    function test_selectorsRouteToHookFacet() public view {
        address hf = hook.facetAddress(IHooks.beforeSwap.selector);
        assertTrue(hf != address(0));
        assertEq(hook.facetAddress(IHooks.afterInitialize.selector), hf);
        assertEq(IHooks.beforeSwap.selector, HookFacet.beforeSwap.selector);
        assertEq(IHooks.afterInitialize.selector, HookFacet.afterInitialize.selector);
    }

    function test_loupeOwnershipAndErc165() public view {
        assertEq(hook.owner(), owner);
        assertEq(hook.facetAddresses().length, 7);
        assertTrue(hook.supportsInterface(type(IDiamondLoupe).interfaceId));
        assertTrue(hook.supportsInterface(type(IDiamondCut).interfaceId));
    }

    function test_poolsBoundWithOrientation() public view {
        LibShield.PoolShield memory s = hook.poolShield(shieldedKey.toId());
        assertTrue(s.bound && s.shielded);
        assertEq(s.baseIsCurrency0, baseIsCurrency0);
        LibShield.PoolShield memory c = hook.poolShield(controlKey.toId());
        assertTrue(c.bound && !c.shielded);
    }

    function test_rejectsStaticFeePool() public {
        PoolKey memory k = PoolKey(currency0, currency1, 3000, 60, IHooks(address(hook)));
        vm.expectRevert();
        manager.initialize(k, TickMath.getSqrtPriceAtTick(0));
    }

    function test_onlyPoolManagerCanCallHook() public {
        vm.expectRevert(abi.encodeWithSelector(HookFacet.NotPoolManager.selector, address(this)));
        IHooks(address(hook)).beforeSwap(
            address(this), shieldedKey, SwapParams(true, -1, TickMath.MIN_SQRT_PRICE + 1), ""
        );
    }

    function test_unknownSelectorReverts() public {
        (bool ok,) = address(hook).call(abi.encodeWithSignature("beforeAddLiquidity()"));
        assertFalse(ok);
    }

    // ------------------------------------------------------------ callback

    function test_callbackFromProxyUpdatesReference() public {
        vm.warp(1_795_800_000);
        uint64 originMs = uint64(block.timestamp) * 1000 - 1500;
        vm.expectEmit(true, true, false, false, address(hook));
        emit LibTelemetry.ReferenceUpdated(1, 0, 0, 0, 0, keccak256(abi.encode(uint64(1))), 0, 0, 0, 0);
        assertTrue(_deliver(1, START_CANONICAL_TICK + 200, originMs));

        LibShield.Reference memory r = hook.currentReference();
        assertEq(r.seq, 1);
        assertEq(r.tick, START_CANONICAL_TICK + 200);
        assertEq(r.originTimestampMs, originMs);
        assertEq(r.receivedAt, block.timestamp);
        assertEq(hook.telemetry().loopsClosed, 1);
        assertEq(hook.telemetry().lastLoopLatencyMs, 1500);
    }

    function test_callbackRejectsDirectCaller() public {
        vm.expectRevert(
            abi.encodeWithSelector(CallbackReceiverFacet.NotCallbackProxy.selector, address(this), address(proxy))
        );
        hook.onReference(reactiveSender, 1, 1, 1, 1, 1, bytes32(0), 1, 1);
    }

    function test_callbackRejectsForeignReactiveContract() public {
        bytes memory payload = abi.encodeCall(
            IParallaxHook.onReference, (address(0), 1, int24(1), uint160(1), 1, 1, bytes32(0), 1, 1)
        );
        address intruder = makeAddr("intruder");
        (bool ok, bytes memory ret) = proxy.deliver(address(hook), intruder, payload, 1_000_000);
        assertFalse(ok);
        assertEq(
            ret,
            abi.encodeWithSelector(CallbackReceiverFacet.CallbackNotAuthorized.selector, intruder, reactiveSender)
        );
        assertEq(hook.currentReference().seq, 0);
    }

    function test_staleCallbackIgnored() public {
        _deliver(2, START_CANONICAL_TICK + 100, uint64(block.timestamp) * 1000);
        _deliver(1, START_CANONICAL_TICK - 100, uint64(block.timestamp) * 1000);
        assertEq(hook.currentReference().seq, 2);
        assertEq(hook.currentReference().tick, START_CANONICAL_TICK + 100);
        assertEq(hook.telemetry().staleCallbacks, 1);
    }

    function test_ownerCanRotateReactiveSender() public {
        address next = makeAddr("nextReactive");
        vm.expectRevert();
        hook.setReactiveSender(next);
        vm.prank(owner);
        hook.setReactiveSender(next);
        bytes memory payload = abi.encodeCall(
            IParallaxHook.onReference, (address(0), 1, int24(1), uint160(1), 1, 1, bytes32(0), 1, 1)
        );
        (bool ok,) = proxy.deliver(address(hook), next, payload, 1_000_000);
        assertTrue(ok);
    }

    function test_payAndCoverDebt() public {
        vm.deal(address(hook), 1 ether);
        proxy.charge(address(hook), 0.1 ether);
        assertEq(address(proxy).balance, 0.1 ether);
        vm.expectRevert();
        hook.pay(1); // only the proxy may pull funds
        vm.prank(owner);
        hook.withdraw(payable(owner), 0.9 ether);
        assertEq(owner.balance, 0.9 ether);
    }

    // ------------------------------------------------------------ fee path

    function test_baseFeeBeforeFirstReference() public {
        (uint24 fee,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertEq(fee, 500);
        _swapExactIn(shieldedKey, _buyBaseZeroForOne(), 1e18);
        assertEq(hook.telemetry().baseSwaps, 1);
    }

    function test_towardSwapPaysSurge_awaySwapPaysBase() public {
        _deliver(1, START_CANONICAL_TICK + 200, uint64(block.timestamp) * 1000);

        (uint24 feeToward, int24 gap, bool toward,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertTrue(toward);
        assertApproxEqAbs(gap, 200, 1);
        assertApproxEqAbs(feeToward, 18_500, 100);

        (uint24 feeAway,, bool towardAway,,) = hook.previewFee(shieldedKey, !_buyBaseZeroForOne());
        assertFalse(towardAway);
        assertEq(feeAway, 500);

        // the control pool sees the same gap but always charges the base fee
        (uint24 feeControl, int24 gapControl, bool towardControl,,) =
            hook.previewFee(controlKey, _buyBaseZeroForOne());
        assertEq(feeControl, 500);
        assertTrue(towardControl);
        assertApproxEqAbs(gapControl, 200, 1);
    }

    function test_surgeDecaysByTimestampNotBlocks() public {
        _deliver(1, START_CANONICAL_TICK + 200, uint64(block.timestamp) * 1000);
        (uint24 f0,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());

        // many blocks, no time: no decay (Base-style 200 ms blocks must not speed it up)
        vm.roll(block.number + 1000);
        (uint24 fBlocks,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertEq(fBlocks, f0);

        vm.warp(block.timestamp + 20);
        (uint24 f1,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertApproxEqAbs(f1 - 500, (f0 - 500) / 2, 1);

        vm.warp(block.timestamp + 20);
        (uint24 f2,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertApproxEqAbs(f2 - 500, (f0 - 500) / 4, 1);
    }

    function test_decayIgnoresCrossChainClockSkew() public {
        vm.warp(1_795_800_000);
        // origin clock claims the swap happened an hour ago: decay must still start at receipt
        _deliver(1, START_CANONICAL_TICK + 200, uint64(block.timestamp - 3600) * 1000);
        (uint24 fee,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertApproxEqAbs(fee, 18_500, 100);
    }

    function test_pausedChargesBase() public {
        _deliver(1, START_CANONICAL_TICK + 200, uint64(block.timestamp) * 1000);
        vm.prank(owner);
        hook.setPaused(true);
        (uint24 fee,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertEq(fee, 500);
    }

    function test_configOnlyOwnerAndValidated() public {
        LibShield.Config memory c = defaultConfig();
        vm.expectRevert(abi.encodeWithSelector(LibDiamond.NotContractOwner.selector, address(this), owner));
        hook.setConfig(c);
        c.maxFee = 2_000_000;
        vm.prank(owner);
        vm.expectRevert(LibShield.InvalidConfig.selector);
        hook.setConfig(c);
    }

    /// @notice The economic claim: after a reference shock, the same arbitrage
    ///         trade extracts less from the shielded pool than from the control.
    function test_shieldedLPsKeepMoreThanControl() public {
        // Base moved +2% (200 ticks); the Unichain pools are stale at the old price.
        _deliver(1, START_CANONICAL_TICK + 200, uint64(block.timestamp) * 1000);
        bool buy = _buyBaseZeroForOne();
        uint256 quoteIn = 20_000e18; // arbitrageur pays pUSD to buy cheap pETH

        BalanceDelta dS = _swapExactIn(shieldedKey, buy, quoteIn);
        BalanceDelta dC = _swapExactIn(controlKey, buy, quoteIn);

        uint256 baseOutShielded = uint256(int256(baseIsCurrency0 ? dS.amount0() : dS.amount1()));
        uint256 baseOutControl = uint256(int256(baseIsCurrency0 ? dC.amount0() : dC.amount1()));
        assertLt(baseOutShielded, baseOutControl);

        // Value the trade at the reference price (3000 * 1.0001^200 ~ 3060.6).
        uint256 refPrice = 3060e18;
        int256 arbPnlShielded = int256(baseOutShielded * refPrice / 1e18) - int256(quoteIn);
        int256 arbPnlControl = int256(baseOutControl * refPrice / 1e18) - int256(quoteIn);
        assertGt(arbPnlControl, 0, "control pool is arbitraged profitably");
        assertLt(arbPnlShielded, arbPnlControl, "shield reduces arbitrage profit");
        assertEq(hook.telemetry().surgedSwaps, 1);
        assertEq(hook.telemetry().baseSwaps, 1);
    }

    function test_benignFlowUnaffected() public {
        _deliver(1, START_CANONICAL_TICK + 200, uint64(block.timestamp) * 1000);
        bool sell = !_buyBaseZeroForOne();
        BalanceDelta dS = _swapExactIn(shieldedKey, sell, 1e18);
        BalanceDelta dC = _swapExactIn(controlKey, sell, 1e18);
        // same fee, same depth -> same output
        assertApproxEqRel(
            baseIsCurrency0 ? dS.amount1() : dS.amount0(), baseIsCurrency0 ? dC.amount1() : dC.amount0(), 1e12
        );
    }

    // ------------------------------------------------------------ diamond upgrade

    function test_ownerCanUpgradeFacet() public {
        TelemetryFacet next = new TelemetryFacet();
        bytes4[] memory sels = new bytes4[](1);
        sels[0] = TelemetryFacet.referenceAge.selector;
        IDiamond.FacetCut[] memory cut = new IDiamond.FacetCut[](1);
        cut[0] = IDiamond.FacetCut(address(next), IDiamond.FacetCutAction.Replace, sels);

        vm.expectRevert();
        hook.diamondCut(cut, address(0), "");
        vm.prank(owner);
        hook.diamondCut(cut, address(0), "");
        assertEq(hook.facetAddress(sels[0]), address(next));
    }
}
