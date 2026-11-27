// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Stand-in for the Reactive callback proxy on the destination chain.
///         Like the real proxy it overwrites the first argument of the payload
///         with the requesting reactive contract before calling the recipient.
contract MockCallbackProxy {
    mapping(address => uint256) public debt;

    function deliver(address recipient, address reactiveSender, bytes memory payload, uint256 gasLimit)
        external
        returns (bool ok, bytes memory ret)
    {
        // payload = selector (4 bytes) | arg0 (32 bytes) | ...
        assembly {
            mstore(add(payload, 36), reactiveSender)
        }
        (ok, ret) = recipient.call{gas: gasLimit}(payload);
    }

    function charge(address payer, uint256 amount) external {
        (bool ok,) = payer.call(abi.encodeWithSignature("pay(uint256)", amount));
        if (!ok) debt[payer] += amount;
    }

    receive() external payable {}
}
