// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IDiamond} from "./IDiamond.sol";

/// @title EIP-2535 diamondCut interface
interface IDiamondCut is IDiamond {
    /// @notice Add/replace/remove any number of functions and optionally execute
    ///         a function with delegatecall.
    function diamondCut(FacetCut[] calldata _diamondCut, address _init, bytes calldata _calldata) external;
}
