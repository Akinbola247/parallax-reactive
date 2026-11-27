// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Minimal stand-in for the Reactive Omni system contract at 0x8888...8888.
///         Records subscriptions and callback requests so tests can replay them.
contract MockSystemContract {
    struct Subscription {
        address subscriber;
        uint256 chainId;
        address contract_;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
        bool active;
    }

    struct CallbackConfiguration_V_1_0 {
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    struct Request {
        address sender;
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    event CallbackRequest(
        uint256 indexed chainId, address indexed sender, address indexed recipient, uint8 version, bytes configuration
    );

    Subscription[] public subs;
    Request[] internal requests;
    mapping(address => uint256) public debt;

    function subscribe(uint256 chainId, address c, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        subs.push(Subscription(msg.sender, chainId, c, t0, t1, t2, t3, true));
    }

    function unsubscribe(uint256 chainId, address c, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        for (uint256 i; i < subs.length; ++i) {
            Subscription storage s = subs[i];
            if (
                s.subscriber == msg.sender && s.chainId == chainId && s.contract_ == c && s.topic0 == t0
                    && s.topic1 == t1 && s.topic2 == t2 && s.topic3 == t3
            ) s.active = false;
        }
    }

    function requestCallbackV_1_0(CallbackConfiguration_V_1_0 memory cfg) external {
        requests.push(Request(msg.sender, cfg.chainId, cfg.recipient, cfg.gasLimit, cfg.payload));
        emit CallbackRequest(cfg.chainId, msg.sender, cfg.recipient, 0, abi.encode(cfg));
    }

    function subscriptionCount() external view returns (uint256) {
        return subs.length;
    }

    function requestCount() external view returns (uint256) {
        return requests.length;
    }

    function request(uint256 i) external view returns (Request memory) {
        return requests[i];
    }

    function setDebt(address c, uint256 amount) external {
        debt[c] = amount;
    }

    receive() external payable {}
}
