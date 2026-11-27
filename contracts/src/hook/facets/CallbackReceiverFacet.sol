// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {LibShield} from "../libraries/LibShield.sol";
import {LibTelemetry} from "../libraries/LibTelemetry.sol";
import {LibDiamond} from "../../diamond/libraries/LibDiamond.sol";

interface ICallbackProxy {
    function debt(address contract_) external view returns (uint256);
}

/// @title CallbackReceiverFacet
/// @notice Destination side of the Reactive loop. Accepts reference-price updates
///         from the Reactive callback proxy on Unichain Sepolia and settles the
///         proxy's fees in ETH.
/// @dev Two checks, as required by Reactive's callback model:
///      1. `msg.sender` must be the callback proxy (no direct calls);
///      2. the first argument, which the network overwrites with the address of the
///         requesting reactive contract, must equal our reactive diamond on Lasna.
///      The reactive-lib-omni `AbstractCallback` keeps both values in immutables.
///      In a diamond they live in storage instead, so the owner can rotate the
///      trusted reactive contract without redeploying the hook address (which is
///      expensive to change because it carries the v4 permission bits).
contract CallbackReceiverFacet {
    error NotCallbackProxy(address caller, address expected);
    error CallbackNotAuthorized(address sender, address expected);
    error InsufficientFunds(uint256 required, uint256 available);
    error TransferFailed();

    /// @notice Reactive callback entry point.
    /// @param rvmSender overwritten by Reactive with the requesting reactive contract
    function onReference(
        address rvmSender,
        uint64 seq,
        int24 tick,
        uint160 originSqrtPriceX96,
        uint64 originBlock,
        uint64 originTimestampMs,
        bytes32 originTxHash,
        uint64 reactiveBlock,
        uint64 reactiveTimestamp
    ) external {
        LibShield.Storage storage s = LibShield.store();
        if (msg.sender != s.callbackProxy) revert NotCallbackProxy(msg.sender, s.callbackProxy);
        if (rvmSender != s.reactiveSender) revert CallbackNotAuthorized(rvmSender, s.reactiveSender);

        // Callbacks can in principle be delivered out of order; never go backwards.
        if (seq <= s.ref.seq) {
            s.telemetry.staleCallbacks++;
            emit LibTelemetry.StaleReferenceIgnored(seq, s.ref.seq);
            return;
        }

        uint64 nowMs = uint64(block.timestamp) * 1000;
        uint64 latencyMs = nowMs > originTimestampMs ? nowMs - originTimestampMs : 0;

        s.ref = LibShield.Reference({
            tick: tick,
            originSqrtPriceX96: originSqrtPriceX96,
            seq: seq,
            originBlock: originBlock,
            originTimestampMs: originTimestampMs,
            reactiveBlock: reactiveBlock,
            reactiveTimestamp: reactiveTimestamp,
            receivedAt: uint64(block.timestamp),
            originTxHash: originTxHash
        });
        s.telemetry.loopsClosed++;
        s.telemetry.lastLoopLatencyMs = latencyMs;

        emit LibTelemetry.ReferenceUpdated(
            seq,
            tick,
            originSqrtPriceX96,
            originBlock,
            originTimestampMs,
            originTxHash,
            reactiveBlock,
            reactiveTimestamp,
            uint64(block.timestamp),
            latencyMs
        );
    }

    /// @notice Called by the callback proxy to collect fees (IPayer).
    function pay(uint256 amount) external {
        address proxy = LibShield.store().callbackProxy;
        if (msg.sender != proxy) revert NotCallbackProxy(msg.sender, proxy);
        _pay(payable(proxy), amount);
    }

    /// @notice Settles any outstanding debt with the proxy from the diamond's balance.
    function coverDebt() external {
        address proxy = LibShield.store().callbackProxy;
        _pay(payable(proxy), ICallbackProxy(proxy).debt(address(this)));
    }

    /// @notice Owner can withdraw unused ETH.
    function withdraw(address payable to, uint256 amount) external {
        LibDiamond.enforceIsContractOwner();
        _pay(to, amount);
    }

    function _pay(address payable to, uint256 amount) private {
        if (address(this).balance < amount) revert InsufficientFunds(amount, address(this).balance);
        if (amount > 0) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        }
    }
}
