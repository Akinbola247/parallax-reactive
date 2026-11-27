// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "v4-core/src/types/BeforeSwapDelta.sol";
import {SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {LPFeeLibrary} from "v4-core/src/libraries/LPFeeLibrary.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";

import {LibShield} from "../libraries/LibShield.sol";
import {LibTelemetry} from "../libraries/LibTelemetry.sol";

/// @title HookFacet
/// @notice Uniswap v4 hook entry points, reached by PoolManager -> Diamond.fallback
///         -> delegatecall. `msg.sender` inside this facet is the PoolManager.
/// @dev The diamond address carries exactly two permission bits:
///      AFTER_INITIALIZE (1 << 12) and BEFORE_SWAP (1 << 7).
contract HookFacet {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using LPFeeLibrary for uint24;

    error NotPoolManager(address caller);
    error PoolMustUseDynamicFee(uint24 fee);
    error PoolNotBound(PoolId id);

    /// @notice Pool attached to the shield.
    event PoolBound(PoolId indexed id, address currency0, address currency1, bool baseIsCurrency0, bool shielded);

    modifier onlyPoolManager() {
        if (msg.sender != LibShield.store().poolManager) revert NotPoolManager(msg.sender);
        _;
    }

    /// @notice Binds a freshly initialised pool. Static-fee pools are rejected,
    ///         because the shield can only act through the dynamic-fee override.
    function afterInitialize(address, PoolKey calldata key, uint160, int24)
        external
        onlyPoolManager
        returns (bytes4)
    {
        if (!key.fee.isDynamicFee()) revert PoolMustUseDynamicFee(key.fee);
        LibShield.Storage storage s = LibShield.store();
        PoolId id = key.toId();
        bool baseIsCurrency0 = Currency.unwrap(key.currency0) == s.baseToken;
        s.pools[id] = LibShield.PoolShield({bound: true, shielded: s.defaultShielded, baseIsCurrency0: baseIsCurrency0});
        emit PoolBound(
            id, Currency.unwrap(key.currency0), Currency.unwrap(key.currency1), baseIsCurrency0, s.defaultShielded
        );
        return IHooks.afterInitialize.selector;
    }

    /// @notice Prices the swap against the cross-chain reference.
    /// @dev Swaps that move the pool toward the reference (the arbitrage leg that
    ///      would extract stale-price value) pay base fee + surge. Everything else
    ///      pays the base fee.
    function beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        LibShield.Storage storage s = LibShield.store();
        PoolId id = key.toId();
        LibShield.PoolShield memory p = s.pools[id];
        if (!p.bound) revert PoolNotBound(id);

        (LibShield.Quote memory q, int24 poolTick) = _quote(s, id, p, params.zeroForOne);
        if (q.fee > s.config.baseFee) {
            s.telemetry.surgedSwaps++;
        } else {
            s.telemetry.baseSwaps++;
        }
        LibTelemetry.emitShieldDecision(id, params.zeroForOne, params.amountSpecified, poolTick, q, s.ref.seq);

        return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, q.fee | LPFeeLibrary.OVERRIDE_FEE_FLAG);
    }

    /// @notice Read-only preview of the fee a swap would pay right now.
    function previewFee(PoolKey calldata key, bool zeroForOne)
        external
        view
        returns (uint24 fee, int24 gapTicks, bool toward, uint256 decay, int24 poolCanonicalTick)
    {
        LibShield.Storage storage s = LibShield.store();
        PoolId id = key.toId();
        LibShield.PoolShield memory p = s.pools[id];
        if (!p.bound) revert PoolNotBound(id);
        (LibShield.Quote memory q, int24 poolTick) = _quote(s, id, p, zeroForOne);
        return (q.fee, q.gapTicks, q.toward, q.decay, LibShield.canonicalTick(poolTick, p.baseIsCurrency0));
    }

    function _quote(LibShield.Storage storage s, PoolId id, LibShield.PoolShield memory p, bool zeroForOne)
        private
        view
        returns (LibShield.Quote memory q, int24 poolTick)
    {
        (, poolTick,,) = IPoolManager(s.poolManager).getSlot0(id);
        LibShield.Config memory c = s.config;
        // Until the first reference lands there is nothing to compare against.
        if (s.ref.seq == 0) {
            q.fee = c.baseFee;
            return (q, poolTick);
        }
        // Decay runs on this chain's clock from the moment the reference landed, so it
        // never depends on cross-chain clock agreement (and never on block counts).
        uint256 elapsedMs = (block.timestamp - s.ref.receivedAt) * 1000;
        q = LibShield.computeFee(
            c,
            s.ref.tick,
            LibShield.canonicalTick(poolTick, p.baseIsCurrency0),
            LibShield.movesCanonicalUp(zeroForOne, p.baseIsCurrency0),
            elapsedMs
        );
        // Control pools record the same divergence telemetry but always pay the base fee.
        if (!p.shielded) q.fee = c.baseFee;
    }
}
