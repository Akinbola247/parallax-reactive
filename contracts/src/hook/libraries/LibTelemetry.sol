// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolId} from "v4-core/src/types/PoolId.sol";
import {LibShield} from "./LibShield.sol";

/// @title LibTelemetry
/// @notice Events that make every stage of the loop observable on-chain. The
///         off-chain benchmark joins them with Base Sepolia and Lasna data.
library LibTelemetry {
    /// @notice A reactive callback closed the loop: origin swap -> Lasna -> here.
    /// @param seq sequence number assigned by the reactive contract
    /// @param tick canonical reference tick
    /// @param originBlock Base Sepolia block of the origin swap
    /// @param originTimestampMs Base Sepolia block time in ms (derived on Lasna from the block number)
    /// @param originTxHash Base Sepolia transaction that moved the reference price
    /// @param reactiveBlock Lasna block that executed react()
    /// @param reactiveTimestamp Lasna block.timestamp (s)
    /// @param destTimestamp Unichain block.timestamp (s)
    /// @param loopLatencyMs destTimestamp*1000 - originTimestampMs (coarse, Unichain has 1 s timestamps)
    event ReferenceUpdated(
        uint64 indexed seq,
        int24 tick,
        uint160 originSqrtPriceX96,
        uint64 originBlock,
        uint64 originTimestampMs,
        bytes32 indexed originTxHash,
        uint64 reactiveBlock,
        uint64 reactiveTimestamp,
        uint64 destTimestamp,
        uint64 loopLatencyMs
    );

    /// @notice A callback arrived after a newer one had already been applied.
    event StaleReferenceIgnored(uint64 indexed seq, uint64 currentSeq);

    /// @notice Fee decision for one swap.
    event ShieldDecision(
        PoolId indexed poolId,
        bool zeroForOne,
        int256 amountSpecified,
        int24 poolTick,
        int24 gapTicks,
        bool toward,
        uint24 fee,
        uint256 decay,
        uint64 refSeq
    );

    function emitShieldDecision(
        PoolId id,
        bool zeroForOne,
        int256 amountSpecified,
        int24 poolTick,
        LibShield.Quote memory q,
        uint64 refSeq
    ) internal {
        emit ShieldDecision(id, zeroForOne, amountSpecified, poolTick, q.gapTicks, q.toward, q.fee, q.decay, refSeq);
    }
}
