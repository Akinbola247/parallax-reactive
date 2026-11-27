// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {LibShield} from "../libraries/LibShield.sol";

/// @title TelemetryFacet
/// @notice Read-side of the latency instrumentation and shield counters.
contract TelemetryFacet {
    function currentReference() external view returns (LibShield.Reference memory) {
        return LibShield.store().ref;
    }

    function telemetry() external view returns (LibShield.Telemetry memory) {
        return LibShield.store().telemetry;
    }

    /// @notice Seconds since the current reference landed on this chain.
    function referenceAge() external view returns (uint256) {
        uint64 receivedAt = LibShield.store().ref.receivedAt;
        return receivedAt == 0 ? type(uint256).max : block.timestamp - receivedAt;
    }
}
