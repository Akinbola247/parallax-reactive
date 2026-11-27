// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolId} from "v4-core/src/types/PoolId.sol";
import {LibShield} from "../libraries/LibShield.sol";
import {LibDiamond} from "../../diamond/libraries/LibDiamond.sol";

/// @title ShieldConfigFacet
/// @notice Owner controls for the fee curve and the trust anchors of the loop.
contract ShieldConfigFacet {
    event ConfigUpdated(LibShield.Config config);
    event PoolShieldSet(PoolId indexed id, bool shielded);
    event ReactiveSenderSet(address reactiveSender);
    event CallbackProxySet(address callbackProxy);
    event DefaultShieldedSet(bool shielded);

    error PoolNotBound(PoolId id);

    function setConfig(LibShield.Config calldata c) external {
        LibDiamond.enforceIsContractOwner();
        LibShield.validate(c);
        LibShield.store().config = c;
        emit ConfigUpdated(c);
    }

    function setPaused(bool paused) external {
        LibDiamond.enforceIsContractOwner();
        LibShield.Storage storage s = LibShield.store();
        s.config.paused = paused;
        emit ConfigUpdated(s.config);
    }

    function setPoolShielded(PoolId id, bool shielded) external {
        LibDiamond.enforceIsContractOwner();
        LibShield.Storage storage s = LibShield.store();
        if (!s.pools[id].bound) revert PoolNotBound(id);
        s.pools[id].shielded = shielded;
        emit PoolShieldSet(id, shielded);
    }

    function setDefaultShielded(bool shielded) external {
        LibDiamond.enforceIsContractOwner();
        LibShield.store().defaultShielded = shielded;
        emit DefaultShieldedSet(shielded);
    }

    function setReactiveSender(address reactiveSender) external {
        LibDiamond.enforceIsContractOwner();
        LibShield.store().reactiveSender = reactiveSender;
        emit ReactiveSenderSet(reactiveSender);
    }

    function setCallbackProxy(address callbackProxy) external {
        LibDiamond.enforceIsContractOwner();
        LibShield.store().callbackProxy = callbackProxy;
        emit CallbackProxySet(callbackProxy);
    }

    // ---------------------------------------------------------------- views

    function shieldConfig() external view returns (LibShield.Config memory) {
        return LibShield.store().config;
    }

    function poolShield(PoolId id) external view returns (LibShield.PoolShield memory) {
        return LibShield.store().pools[id];
    }

    function trustAnchors()
        external
        view
        returns (address poolManager, address callbackProxy, address reactiveSender, address baseToken, uint256 originChainId)
    {
        LibShield.Storage storage s = LibShield.store();
        return (s.poolManager, s.callbackProxy, s.reactiveSender, s.baseToken, s.originChainId);
    }
}
