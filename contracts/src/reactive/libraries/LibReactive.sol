// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title LibReactive
/// @notice Diamond storage for the Parallax reactive contract on Reactive Lasna.
/// @dev Reactive Omni executes `react()` as an ordinary transaction against the
///      contract's own persistent state (there is no separate ReactVM copy), so the
///      owner-facing config and the event-driven state live in one storage struct.
library LibReactive {
    bytes32 internal constant STORAGE_POSITION =
        bytes32(uint256(keccak256("parallax.reactive.storage.v1")) - 1);

    /// keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)")
    uint256 internal constant V4_SWAP_TOPIC0 = 0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f;

    struct Origin {
        uint256 chainId; // Base Sepolia (84532)
        address poolManager; // Uniswap v4 PoolManager on the origin chain
        bytes32 poolId; // reference pool id (topic1 of Swap)
        bool baseIsCurrency0; // orientation of the origin pool
    }

    struct Destination {
        uint256 chainId; // Unichain Sepolia (1301)
        address hook; // Parallax hook diamond
        uint64 gasLimit; // callback gas limit (>= 100_000)
    }

    /// @notice Converts an origin block number to a millisecond timestamp. OP-stack
    ///         chains produce blocks on a fixed cadence, so time is linear in height.
    ///         Base Sepolia exposes `timestampMs` on its blocks and uses 200 ms
    ///         blocks; the anchor is read from a real block at deploy time and the
    ///         off-chain benchmark re-checks every derived value.
    struct Clock {
        uint64 anchorBlock;
        uint64 anchorTimestampMs;
        uint32 blockTimeMs;
    }

    struct State {
        uint64 seq; // last forwarded sequence number
        int24 lastForwardedTick;
        int24 lastObservedTick;
        uint160 lastObservedSqrtPriceX96;
        uint64 lastObservedBlock;
        bytes32 lastObservedTxHash;
        bool hasForwarded;
        uint64 observed; // matching Swap logs seen
        uint64 forwarded; // callbacks requested
    }

    struct Storage {
        Origin origin;
        Destination destination;
        Clock clock;
        State state;
        uint24 thresholdTicks; // min canonical move since last forward
        bool paused;
        bool subscribed;
    }

    function store() internal pure returns (Storage storage s) {
        bytes32 position = STORAGE_POSITION;
        assembly {
            s.slot := position
        }
    }

    function originTimestampMs(Clock memory c, uint256 blockNumber) internal pure returns (uint64) {
        if (blockNumber >= c.anchorBlock) {
            return c.anchorTimestampMs + uint64(blockNumber - c.anchorBlock) * c.blockTimeMs;
        }
        return c.anchorTimestampMs - uint64(c.anchorBlock - blockNumber) * c.blockTimeMs;
    }
}
