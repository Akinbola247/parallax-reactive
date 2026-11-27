// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {DiamondInit} from "../diamond/DiamondInit.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {LibReactive} from "./libraries/LibReactive.sol";

/// @title ParallaxReactiveInit
/// @notice Initialiser executed in the reactive diamond's constructor. It stores
///         the loop configuration and opens the subscription to the origin pool's
///         Swap events (topic1 = pool id).
contract ParallaxReactiveInit is DiamondInit {
    ISystemContract internal constant SYSTEM = ISystemContract(payable(0x8888888888888888888888888888888888888888));
    uint256 internal constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;

    struct InitArgs {
        LibReactive.Origin origin;
        LibReactive.Destination destination;
        LibReactive.Clock clock;
        uint24 thresholdTicks;
        bool subscribe; // false in environments without a system contract
    }

    function init(InitArgs calldata a) external payable {
        _registerStandardInterfaces();
        LibReactive.Storage storage s = LibReactive.store();
        s.origin = a.origin;
        s.destination = a.destination;
        s.clock = a.clock;
        s.thresholdTicks = a.thresholdTicks;
        if (a.subscribe) {
            SYSTEM.subscribe(
                a.origin.chainId,
                a.origin.poolManager,
                LibReactive.V4_SWAP_TOPIC0,
                uint256(a.origin.poolId),
                REACTIVE_IGNORE,
                REACTIVE_IGNORE
            );
            s.subscribed = true;
        }
    }
}
