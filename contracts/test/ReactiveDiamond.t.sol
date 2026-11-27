// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ReactiveFixture, IParallaxReactive} from "./utils/ReactiveFixture.sol";
import {MockSystemContract} from "./mocks/MockSystemContract.sol";
import {LibReactive} from "../src/reactive/libraries/LibReactive.sol";
import {LibDiamond} from "../src/diamond/libraries/LibDiamond.sol";

interface IOnReference {
    function onReference(address, uint64, int24, uint160, uint64, uint64, bytes32, uint64, uint64) external;
}

/// @notice Reactive diamond on a mocked Reactive Omni system contract.
contract ReactiveDiamondTest is ReactiveFixture {
    address internal hookAddr = address(0x1080); // any address, payload is inspected directly

    function setUp() public {
        _setUpReactive(hookAddr, true);
    }

    function test_constructorSubscribesToPoolSwaps() public view {
        assertEq(sys.subscriptionCount(), 1);
        (address subscriber, uint256 chainId, address c, uint256 t0, uint256 t1, uint256 t2,, bool active) = sys.subs(0);
        assertEq(subscriber, address(reactive), "subscription belongs to the diamond, not the facet");
        assertEq(chainId, BASE_SEPOLIA);
        assertEq(c, ORIGIN_POOL_MANAGER);
        assertEq(t0, SWAP_TOPIC0);
        assertEq(t1, uint256(ORIGIN_POOL_ID));
        assertEq(t2, 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad);
        assertTrue(active);
        (,,,,, bool subscribed) = reactive.reactiveConfig();
        assertTrue(subscribed);
    }

    function test_serviceProviderIsSystem() public view {
        assertEq(reactive._SERVICE_PROVIDER(), SYSTEM);
        assertEq(reactive.owner(), reactiveOwner);
        assertEq(reactive.facetAddresses().length, 5);
    }

    function test_reactOnlySystem() public {
        IParallaxReactive.LogRecord memory l = _swapLog(ORIGIN_POOL_ID, 80_100, ANCHOR_BLOCK + 5, 0xabc);
        vm.expectRevert();
        reactive.react(l);
    }

    function test_firstSwapForwardsCallback() public {
        _react(_swapLog(ORIGIN_POOL_ID, 80_100, ANCHOR_BLOCK + 5, 0xabc));
        assertEq(sys.requestCount(), 1);
        MockSystemContract.Request memory r = sys.request(0);
        assertEq(r.sender, address(reactive));
        assertEq(r.chainId, UNICHAIN_SEPOLIA);
        assertEq(r.recipient, hookAddr);
        assertEq(r.gasLimit, 300_000);

        // payload = onReference(address(0), seq, tick, sqrtP, originBlock, originMs, txHash, reactiveBlock, reactiveTs)
        assertEq(bytes4(r.payload), IOnReference.onReference.selector);
        (address placeholder, uint64 seq, int24 tick,, uint64 originBlock, uint64 originMs, bytes32 txh, uint64 rb, uint64 rts) =
            abi.decode(_args(r.payload), (address, uint64, int24, uint160, uint64, uint64, bytes32, uint64, uint64));
        assertEq(placeholder, address(0), "first argument reserved for the injected sender");
        assertEq(seq, 1);
        assertEq(tick, 80_100);
        assertEq(originBlock, ANCHOR_BLOCK + 5);
        assertEq(originMs, ANCHOR_MS + 5 * 200, "200 ms Base Sepolia blocks");
        assertEq(txh, bytes32(uint256(0xabc)));
        assertEq(rb, block.number);
        assertEq(rts, block.timestamp);
    }

    function test_thresholdSuppressesNoise() public {
        _react(_swapLog(ORIGIN_POOL_ID, 80_100, ANCHOR_BLOCK + 1, 1));
        _react(_swapLog(ORIGIN_POOL_ID, 80_105, ANCHOR_BLOCK + 2, 2)); // +5 < 10
        assertEq(sys.requestCount(), 1);
        _react(_swapLog(ORIGIN_POOL_ID, 80_109, ANCHOR_BLOCK + 3, 3)); // +9 cumulative
        assertEq(sys.requestCount(), 1);
        _react(_swapLog(ORIGIN_POOL_ID, 80_110, ANCHOR_BLOCK + 4, 4)); // +10 crosses
        assertEq(sys.requestCount(), 2);
        _react(_swapLog(ORIGIN_POOL_ID, 80_000, ANCHOR_BLOCK + 5, 5)); // -110
        assertEq(sys.requestCount(), 3);
        LibReactive.State memory st = reactive.reactiveState();
        assertEq(st.observed, 5);
        assertEq(st.forwarded, 3);
        assertEq(st.seq, 3);
        assertEq(st.lastForwardedTick, 80_000);
    }

    function test_ignoresOtherPoolsChainsAndEvents() public {
        _react(_swapLog(keccak256("other pool"), 80_100, ANCHOR_BLOCK, 1));
        IParallaxReactive.LogRecord memory l = _swapLog(ORIGIN_POOL_ID, 80_100, ANCHOR_BLOCK, 1);
        l.chainId = 1301;
        _react(l);
        l = _swapLog(ORIGIN_POOL_ID, 80_100, ANCHOR_BLOCK, 1);
        l.topic0 = 123;
        _react(l);
        l = _swapLog(ORIGIN_POOL_ID, 80_100, ANCHOR_BLOCK, 1);
        l.contractAddress = address(0xdead);
        _react(l);
        assertEq(sys.requestCount(), 0);
        assertEq(reactive.reactiveState().observed, 0);
    }

    function test_pauseStopsForwardingButKeepsObserving() public {
        vm.prank(reactiveOwner);
        reactive.setPaused(true);
        _react(_swapLog(ORIGIN_POOL_ID, 80_100, ANCHOR_BLOCK, 1));
        assertEq(sys.requestCount(), 0);
        assertEq(reactive.reactiveState().observed, 1);
    }

    function test_ownerConfig() public {
        vm.expectRevert(abi.encodeWithSelector(LibDiamond.NotContractOwner.selector, address(this), reactiveOwner));
        reactive.setThreshold(1);

        vm.startPrank(reactiveOwner);
        reactive.setThreshold(25);
        vm.expectRevert();
        reactive.setDestination(1301, hookAddr, 99_999);
        reactive.setDestination(1301, address(0x2080), 400_000);
        reactive.setClock(100, 5000, 1000);
        reactive.unsubscribe();
        vm.stopPrank();

        (, LibReactive.Destination memory d, LibReactive.Clock memory c, uint24 th,, bool subscribed) =
            reactive.reactiveConfig();
        assertEq(th, 25);
        assertEq(d.hook, address(0x2080));
        assertEq(d.gasLimit, 400_000);
        assertEq(c.blockTimeMs, 1000);
        assertFalse(subscribed);
        (,,,,,,, bool active) = sys.subs(0);
        assertFalse(active);
    }

    function test_payOnlySystem() public {
        vm.deal(address(reactive), 1 ether);
        vm.expectRevert();
        reactive.pay(1);
        vm.prank(SYSTEM);
        reactive.pay(0.25 ether);
        assertEq(SYSTEM.balance, 0.25 ether);
    }

    function test_coverDebt() public {
        vm.deal(address(reactive), 1 ether);
        sys.setDebt(address(reactive), 0.1 ether);
        reactive.coverDebt();
        assertEq(SYSTEM.balance, 0.1 ether);
    }

    function testFuzz_originClockLinear(uint32 dBlocks) public {
        _react(_swapLog(ORIGIN_POOL_ID, 80_100, uint256(ANCHOR_BLOCK) + dBlocks, 7));
        (,,,, , uint64 originMs,,,) = abi.decode(
            _args(sys.request(0).payload), (address, uint64, int24, uint160, uint64, uint64, bytes32, uint64, uint64)
        );
        assertEq(originMs, ANCHOR_MS + uint64(dBlocks) * 200);
    }

    function _args(bytes memory payload) internal pure returns (bytes memory out) {
        out = new bytes(payload.length - 4);
        for (uint256 i; i < out.length; ++i) {
            out[i] = payload[i + 4];
        }
    }
}

/// @notice Orientation: when the base asset is currency1 on Base the tick is negated.
contract ReactiveInvertedTest is ReactiveFixture {
    function setUp() public {
        _setUpReactive(address(0x1080), false);
    }

    function test_invertedPoolNegatesTick() public {
        _react(_swapLog(ORIGIN_POOL_ID, -80_100, ANCHOR_BLOCK, 1));
        assertEq(reactive.reactiveState().lastObservedTick, 80_100);
    }
}
