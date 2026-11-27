// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {LibReactive} from "../libraries/LibReactive.sol";

/// @title ReactFacet
/// @notice The reactive half of Parallax. Watches the reference Uniswap v4 pool
///         on Base Sepolia and pushes divergence-worthy price moves to the hook on
///         Unichain Sepolia.
/// @dev Runs behind the diamond via delegatecall. `AbstractReactive` contributes
///      `onlySystem` and `pay()`; its `_SERVICE_PROVIDER` is an immutable, which
///      lives in this facet's bytecode and therefore survives delegatecall.
contract ReactFacet is AbstractReactive {
    /// @notice A Swap on the reference pool reached Reactive.
    event SwapObserved(
        uint64 indexed originBlock, bytes32 indexed originTxHash, int24 tick, uint160 sqrtPriceX96, bool forwarded
    );

    /// @notice A callback to the destination hook was requested.
    event ReferenceForwarded(
        uint64 indexed seq,
        int24 tick,
        int24 moveTicks,
        uint64 originBlock,
        uint64 originTimestampMs,
        bytes32 indexed originTxHash
    );

    /// selector of CallbackReceiverFacet.onReference on the hook diamond
    bytes4 internal constant ON_REFERENCE_SELECTOR =
        bytes4(keccak256("onReference(address,uint64,int24,uint160,uint64,uint64,bytes32,uint64,uint64)"));

    /// @notice Entry point called by the Reactive system contract for each matching log.
    function react(LogRecord calldata log_) external onlySystem {
        LibReactive.Storage storage s = LibReactive.store();
        // Non-matching logs fall through: reverting would still be billed.
        if (
            log_.chainId != s.origin.chainId || log_.contractAddress != s.origin.poolManager
                || log_.topic0 != LibReactive.V4_SWAP_TOPIC0 || bytes32(log_.topic1) != s.origin.poolId
                || log_.opCode != 3
        ) return;

        (,, uint160 sqrtPriceX96,, int24 tick,) =
            abi.decode(log_.data, (int128, int128, uint160, uint128, int24, uint24));
        int24 canonical = s.origin.baseIsCurrency0 ? tick : -tick;

        LibReactive.State storage st = s.state;
        st.observed++;
        st.lastObservedTick = canonical;
        st.lastObservedSqrtPriceX96 = sqrtPriceX96;
        st.lastObservedBlock = uint64(log_.blockNumber);
        st.lastObservedTxHash = bytes32(log_.txHash);

        int24 move = canonical - st.lastForwardedTick;
        uint24 absMove = uint24(move >= 0 ? move : -move);
        bool forward = !s.paused && (!st.hasForwarded || absMove >= s.thresholdTicks);
        emit SwapObserved(uint64(log_.blockNumber), bytes32(log_.txHash), canonical, sqrtPriceX96, forward);
        if (!forward) return;

        _forward(s, move);
    }

    function _forward(LibReactive.Storage storage s, int24 move) internal {
        LibReactive.State storage st = s.state;
        uint64 seq = ++st.seq;
        st.lastForwardedTick = st.lastObservedTick;
        st.hasForwarded = true;
        st.forwarded++;

        uint64 originMs = LibReactive.originTimestampMs(s.clock, st.lastObservedBlock);
        bytes memory payload = abi.encodeWithSelector(
            ON_REFERENCE_SELECTOR,
            address(0), // overwritten by Reactive with this contract's address
            seq,
            st.lastObservedTick,
            st.lastObservedSqrtPriceX96,
            st.lastObservedBlock,
            originMs,
            st.lastObservedTxHash,
            uint64(block.number),
            uint64(block.timestamp)
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: s.destination.chainId,
                recipient: s.destination.hook,
                gasLimit: s.destination.gasLimit,
                payload: payload
            })
        );
        emit ReferenceForwarded(seq, st.lastObservedTick, move, st.lastObservedBlock, originMs, st.lastObservedTxHash);
    }
}
