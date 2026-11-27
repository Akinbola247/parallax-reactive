// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {DiamondInit} from "../diamond/DiamondInit.sol";
import {LibShield} from "./libraries/LibShield.sol";

/// @title ParallaxHookInit
/// @notice One-shot initialiser executed (via delegatecall) in the diamond constructor.
contract ParallaxHookInit is DiamondInit {
    struct InitArgs {
        address poolManager;
        address callbackProxy;
        address reactiveSender;
        address baseToken;
        uint256 originChainId;
        LibShield.Config config;
    }

    function init(InitArgs calldata a) external payable {
        _registerStandardInterfaces();
        LibShield.validate(a.config);
        LibShield.Storage storage s = LibShield.store();
        s.poolManager = a.poolManager;
        s.callbackProxy = a.callbackProxy;
        s.reactiveSender = a.reactiveSender;
        s.baseToken = a.baseToken;
        s.originChainId = a.originChainId;
        s.config = a.config;
        s.defaultShielded = true;
    }
}
