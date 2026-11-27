// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolId} from "v4-core/src/types/PoolId.sol";

/// @title LibShield
/// @notice Diamond storage ("AppStorage" for the hook diamond) and the pure
///         fee-curve maths shared by the hook facets.
/// @dev All prices are handled as *canonical ticks*: the tick of the base asset
///      (pETH) quoted in the quote asset (pUSD). A pool whose currency0 is the quote
///      asset reports the inverse price, so its tick is negated before comparison.
///      One tick is ~1 basis point, so a tick gap reads directly as divergence in bps.
library LibShield {
    bytes32 internal constant STORAGE_POSITION = bytes32(uint256(keccak256("parallax.hook.shield.storage.v1")) - 1);

    uint24 internal constant PIPS_PER_TICK = 100; // 1 tick ~= 1 bp = 100 pips (1 pip = 1e-6)
    uint24 internal constant MAX_LP_FEE = 1_000_000; // mirrors LPFeeLibrary.MAX_LP_FEE
    uint256 internal constant ONE = 1e18;

    error InvalidConfig();

    /// @notice Tunable parameters of the shield. Fees are in pips (1e-6).
    struct Config {
        uint24 baseFee; // fee for benign flow and for unshielded pools
        uint24 maxFee; // hard cap on the dynamic fee
        uint24 deadbandTicks; // divergence below this is treated as noise
        uint16 captureBps; // share of the divergence charged as surge (10_000 = 100%)
        uint32 halfLifeMs; // surge halves every `halfLifeMs` after the reference lands
        bool paused; // when true every swap pays `baseFee`
    }

    /// @notice Latest reference price delivered by the reactive contract.
    struct Reference {
        int24 tick; // canonical tick on the reference venue (Base Sepolia)
        uint160 originSqrtPriceX96; // raw sqrtPriceX96 of the origin pool
        uint64 seq; // monotonic sequence number assigned on Reactive
        uint64 originBlock; // Base Sepolia block of the origin swap
        uint64 originTimestampMs; // Base Sepolia block time (ms) of the origin swap
        uint64 reactiveBlock; // Lasna block in which react() ran
        uint64 reactiveTimestamp; // Lasna block.timestamp (s) of react()
        uint64 receivedAt; // Unichain block.timestamp (s) when the callback landed
        bytes32 originTxHash; // Base Sepolia tx hash of the origin swap
    }

    struct PoolShield {
        bool bound; // initialised through this hook
        bool shielded; // false = control pool (always base fee)
        bool baseIsCurrency0; // orientation of the pool relative to the canonical price
    }

    struct Telemetry {
        uint64 loopsClosed; // callbacks accepted
        uint64 staleCallbacks; // callbacks ignored because a newer seq was already applied
        uint64 surgedSwaps; // swaps that paid more than the base fee
        uint64 baseSwaps; // swaps that paid the base fee
        uint64 lastLoopLatencyMs; // origin block time -> Unichain block time, coarse (1 s resolution on Unichain)
    }

    struct Storage {
        address poolManager;
        address callbackProxy;
        address reactiveSender; // address injected by Reactive as the first callback argument
        address baseToken; // pETH on this chain
        uint256 originChainId;
        bool defaultShielded;
        Config config;
        Reference ref;
        Telemetry telemetry;
        mapping(PoolId => PoolShield) pools;
    }

    function store() internal pure returns (Storage storage s) {
        bytes32 position = STORAGE_POSITION;
        assembly {
            s.slot := position
        }
    }

    function validate(Config memory c) internal pure {
        if (c.maxFee > MAX_LP_FEE || c.baseFee > c.maxFee || c.captureBps > 10_000 || c.halfLifeMs == 0) {
            revert InvalidConfig();
        }
    }

    /// @notice Canonical tick of a pool given its orientation.
    function canonicalTick(int24 poolTick, bool baseIsCurrency0) internal pure returns (int24) {
        return baseIsCurrency0 ? poolTick : -poolTick;
    }

    /// @notice Whether a swap pushes the canonical price up.
    /// @dev zeroForOne always lowers the pool's own tick. If the pool is inverted
    ///      (base asset is currency1) a lower pool tick is a higher canonical tick.
    function movesCanonicalUp(bool zeroForOne, bool baseIsCurrency0) internal pure returns (bool) {
        return zeroForOne != baseIsCurrency0;
    }

    /// @notice 2^(-elapsed/halfLife) in 1e18 fixed point. Exact at every whole
    ///         half-life, linear between them (max error ~4.3% of the value).
    function decayFactor(uint256 elapsedMs, uint256 halfLifeMs) internal pure returns (uint256) {
        uint256 halvings = elapsedMs / halfLifeMs;
        if (halvings >= 60) return 0;
        uint256 rem = elapsedMs % halfLifeMs;
        uint256 whole = ONE >> halvings;
        // between two halvings: whole * (1 - rem / (2 * halfLife))
        return whole - (whole * rem) / (2 * halfLifeMs);
    }

    /// @notice Result of a fee evaluation, emitted for telemetry and used by previews.
    struct Quote {
        uint24 fee;
        int24 gapTicks; // reference - pool (canonical)
        bool toward; // swap moves the pool toward the reference
        uint256 decay; // 1e18 fixed point
    }

    /// @notice Pure fee curve.
    /// @param c shield configuration
    /// @param refTick canonical reference tick
    /// @param poolCanonicalTick canonical tick of the pool before the swap
    /// @param moveUp whether the swap pushes the canonical price up
    /// @param elapsedMs time since the reference landed on this chain
    function computeFee(Config memory c, int24 refTick, int24 poolCanonicalTick, bool moveUp, uint256 elapsedMs)
        internal
        pure
        returns (Quote memory q)
    {
        q.fee = c.baseFee;
        q.gapTicks = refTick - poolCanonicalTick;
        q.toward = (q.gapTicks > 0 && moveUp) || (q.gapTicks < 0 && !moveUp);
        q.decay = decayFactor(elapsedMs, c.halfLifeMs);
        if (c.paused || !q.toward) return q;

        uint256 absGap = uint256(q.gapTicks > 0 ? int256(q.gapTicks) : -int256(q.gapTicks));
        if (absGap <= c.deadbandTicks) return q;

        uint256 surge = (absGap * PIPS_PER_TICK * c.captureBps / 10_000) * q.decay / ONE;
        uint256 fee = uint256(c.baseFee) + surge;
        q.fee = fee > c.maxFee ? c.maxFee : uint24(fee);
    }
}
