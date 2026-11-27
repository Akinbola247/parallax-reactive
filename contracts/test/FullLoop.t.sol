// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {HookFixture} from "./utils/HookFixture.sol";
import {ReactiveFixture, IParallaxReactive} from "./utils/ReactiveFixture.sol";
import {MockSystemContract} from "./mocks/MockSystemContract.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {LibShield} from "../src/hook/libraries/LibShield.sol";

/// @notice End to end on one EVM: a real v4 Swap log from a vanilla "reference"
///         pool -> ReactFacet (via the mocked system contract) -> callback proxy
///         (sender injection) -> hook diamond -> fee on the next arbitrage swap.
contract FullLoopTest is HookFixture, ReactiveFixture {
    using PoolIdLibrary for PoolKey;

    PoolKey internal refKey; // stands in for the Base Sepolia pool

    function setUp() public {
        _setUpHook();
        // vanilla reference pool, same pair, static 0.05% fee, no hook
        refKey = PoolKey(currency0, currency1, 500, 60, IHooks(address(0)));
        manager.initialize(
            refKey, TickMath.getSqrtPriceAtTick(baseIsCurrency0 ? START_CANONICAL_TICK : -START_CANONICAL_TICK)
        );
        _addFullRange(refKey, LIQUIDITY);

        _setUpReactiveWithPool(address(hook), baseIsCurrency0, PoolId.unwrap(refKey.toId()));
        vm.prank(owner);
        hook.setReactiveSender(address(reactive));
        vm.warp(1_795_803_400); // a realistic clock, after the origin anchor
    }

    /// @dev Converts the PoolManager Swap log into the LogRecord Reactive delivers.
    function _captureSwapLog() internal returns (IParallaxReactive.LogRecord memory rec) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(manager) && uint256(logs[i].topics[0]) == SWAP_TOPIC0) {
                rec = IParallaxReactive.LogRecord({
                    chainId: BASE_SEPOLIA,
                    contractAddress: ORIGIN_POOL_MANAGER,
                    topic0: uint256(logs[i].topics[0]),
                    topic1: uint256(logs[i].topics[1]),
                    topic2: uint256(logs[i].topics[2]),
                    topic3: 0,
                    data: logs[i].data,
                    blockNumber: ANCHOR_BLOCK + 50,
                    opCode: logs[i].topics.length,
                    blockHash: 0,
                    txHash: 0x5eed,
                    logIndex: 0
                });
            }
        }
    }

    function _shockAndDeliver(uint256 quoteIn) internal returns (MockSystemContract.Request memory r) {
        vm.recordLogs();
        _swapExactIn(refKey, _buyBaseZeroForOne(), quoteIn);
        IParallaxReactive.LogRecord memory rec = _captureSwapLog();
        assertEq(rec.opCode, 3, "Swap carries 3 topics: signature, pool id, sender");
        assertEq(bytes32(rec.topic1), PoolId.unwrap(refKey.toId()));

        uint256 before = sys.requestCount();
        _react(rec);
        assertEq(sys.requestCount(), before + 1, "reactive contract requested a callback");
        r = sys.request(before);
        assertEq(r.sender, address(reactive));
        assertEq(r.recipient, address(hook));

        (bool ok,) = proxy.deliver(r.recipient, r.sender, r.payload, r.gasLimit);
        assertTrue(ok, "callback accepted by the hook");
    }

    function test_fullLoop_shockToSurge() public {
        _shockAndDeliver(30_000e18);

        LibShield.Reference memory ref = hook.currentReference();
        assertEq(ref.seq, 1);
        assertEq(ref.tick, _canonicalTick(refKey), "reference = post-shock price of the origin pool");
        assertGt(ref.tick, START_CANONICAL_TICK + 50);
        assertEq(ref.originTxHash, bytes32(uint256(0x5eed)));
        assertEq(ref.originTimestampMs, ANCHOR_MS + 50 * 200);

        (uint24 feeS,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        (uint24 feeC,,,,) = hook.previewFee(controlKey, _buyBaseZeroForOne());
        assertGt(feeS, 5000, "arbitrage leg pays a surge on the shielded pool");
        assertEq(feeC, 500, "control pool charges the base fee");

        BalanceDelta dS = _swapExactIn(shieldedKey, _buyBaseZeroForOne(), 10_000e18);
        BalanceDelta dC = _swapExactIn(controlKey, _buyBaseZeroForOne(), 10_000e18);
        int128 outS = baseIsCurrency0 ? dS.amount0() : dS.amount1();
        int128 outC = baseIsCurrency0 ? dC.amount0() : dC.amount1();
        assertLt(outS, outC, "arbitrageur receives less from the shielded pool");
    }

    function test_fullLoop_callbackGasFitsBudget() public {
        MockSystemContract.Request memory r = _shockAndDeliver(30_000e18);
        // measure the hook-side cost of a callback against the requested limit
        vm.recordLogs();
        uint256 g = gasleft();
        (bool ok,) = proxy.deliver(r.recipient, r.sender, r.payload, r.gasLimit);
        uint256 used = g - gasleft();
        assertTrue(ok);
        assertLt(used, r.gasLimit / 2, "callback uses well under the requested gas limit");
    }

    function test_fullLoop_reverseShock() public {
        _shockAndDeliver(30_000e18);
        // now crash the reference below the start; the arbitrage direction flips
        vm.recordLogs();
        _swapExactIn(refKey, !_buyBaseZeroForOne(), 30e18);
        IParallaxReactive.LogRecord memory rec = _captureSwapLog();
        _react(rec);
        MockSystemContract.Request memory r = sys.request(1);
        (bool ok,) = proxy.deliver(r.recipient, r.sender, r.payload, r.gasLimit);
        assertTrue(ok);
        assertEq(hook.currentReference().seq, 2);
        assertLt(hook.currentReference().tick, START_CANONICAL_TICK);
        (uint24 sellFee,, bool toward,,) = hook.previewFee(shieldedKey, !_buyBaseZeroForOne());
        assertTrue(toward);
        assertGt(sellFee, 500);
        (uint24 buyFee,,,,) = hook.previewFee(shieldedKey, _buyBaseZeroForOne());
        assertEq(buyFee, 500);
    }
}
