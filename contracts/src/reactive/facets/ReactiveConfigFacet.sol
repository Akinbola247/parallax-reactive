// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {LibDiamond} from "../../diamond/libraries/LibDiamond.sol";
import {LibReactive} from "../libraries/LibReactive.sol";

/// @title ReactiveConfigFacet
/// @notice Owner controls for the reactive diamond: subscription lifecycle,
///         destination, threshold, origin clock and REACT balance management.
contract ReactiveConfigFacet {
    ISystemContract internal constant SYSTEM = ISystemContract(payable(0x8888888888888888888888888888888888888888));
    uint256 internal constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    uint64 internal constant MIN_CALLBACK_GAS = 100_000;

    event Subscribed(uint256 chainId, address poolManager, bytes32 poolId);
    event Unsubscribed(uint256 chainId, address poolManager, bytes32 poolId);
    event DestinationSet(uint256 chainId, address hook, uint64 gasLimit);
    event ThresholdSet(uint24 thresholdTicks);
    event ClockSet(uint64 anchorBlock, uint64 anchorTimestampMs, uint32 blockTimeMs);
    event PausedSet(bool paused);

    error GasLimitTooLow(uint64 gasLimit);
    error InsufficientFunds(uint256 required, uint256 available);
    error TransferFailed();

    function subscribe() external {
        LibDiamond.enforceIsContractOwner();
        LibReactive.Storage storage s = LibReactive.store();
        _subscribe(s);
    }

    function unsubscribe() external {
        LibDiamond.enforceIsContractOwner();
        LibReactive.Storage storage s = LibReactive.store();
        SYSTEM.unsubscribe(
            s.origin.chainId,
            s.origin.poolManager,
            LibReactive.V4_SWAP_TOPIC0,
            uint256(s.origin.poolId),
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );
        s.subscribed = false;
        emit Unsubscribed(s.origin.chainId, s.origin.poolManager, s.origin.poolId);
    }

    function setDestination(uint256 chainId, address hook, uint64 gasLimit) external {
        LibDiamond.enforceIsContractOwner();
        if (gasLimit < MIN_CALLBACK_GAS) revert GasLimitTooLow(gasLimit);
        LibReactive.store().destination = LibReactive.Destination(chainId, hook, gasLimit);
        emit DestinationSet(chainId, hook, gasLimit);
    }

    function setThreshold(uint24 thresholdTicks) external {
        LibDiamond.enforceIsContractOwner();
        LibReactive.store().thresholdTicks = thresholdTicks;
        emit ThresholdSet(thresholdTicks);
    }

    function setClock(uint64 anchorBlock, uint64 anchorTimestampMs, uint32 blockTimeMs) external {
        LibDiamond.enforceIsContractOwner();
        LibReactive.store().clock = LibReactive.Clock(anchorBlock, anchorTimestampMs, blockTimeMs);
        emit ClockSet(anchorBlock, anchorTimestampMs, blockTimeMs);
    }

    function setPaused(bool paused) external {
        LibDiamond.enforceIsContractOwner();
        LibReactive.store().paused = paused;
        emit PausedSet(paused);
    }

    /// @notice Settles debt with the system contract from the diamond's own balance.
    function coverDebt() external {
        uint256 amount = IPayable(payable(address(SYSTEM))).debt(address(this));
        _send(payable(address(SYSTEM)), amount);
    }

    function withdraw(address payable to, uint256 amount) external {
        LibDiamond.enforceIsContractOwner();
        _send(to, amount);
    }

    // ---------------------------------------------------------------- views

    function reactiveConfig()
        external
        view
        returns (
            LibReactive.Origin memory origin,
            LibReactive.Destination memory destination,
            LibReactive.Clock memory clock,
            uint24 thresholdTicks,
            bool paused,
            bool subscribed
        )
    {
        LibReactive.Storage storage s = LibReactive.store();
        return (s.origin, s.destination, s.clock, s.thresholdTicks, s.paused, s.subscribed);
    }

    function reactiveState() external view returns (LibReactive.State memory) {
        return LibReactive.store().state;
    }

    // ------------------------------------------------------------- internal

    function _subscribe(LibReactive.Storage storage s) internal {
        SYSTEM.subscribe(
            s.origin.chainId,
            s.origin.poolManager,
            LibReactive.V4_SWAP_TOPIC0,
            uint256(s.origin.poolId),
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );
        s.subscribed = true;
        emit Subscribed(s.origin.chainId, s.origin.poolManager, s.origin.poolId);
    }

    function _send(address payable to, uint256 amount) private {
        if (address(this).balance < amount) revert InsufficientFunds(amount, address(this).balance);
        if (amount > 0) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        }
    }
}
