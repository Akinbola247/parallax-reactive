// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";

/// @title ParallaxFaucet
/// @notice In-app faucet on Base Sepolia. Anyone can draw a fixed amount of pETH
///         and pUSD to fire price shocks from the Parallax site. The cooldown is
///         measured in seconds (block.timestamp), never in blocks, because Base
///         Sepolia produces a block every 200 ms.
contract ParallaxFaucet {
    ERC20 public immutable pETH;
    ERC20 public immutable pUSD;
    uint256 public constant BASE_DRIP = 20e18; // 20 pETH
    uint256 public constant QUOTE_DRIP = 60_000e18; // 60,000 pUSD
    uint256 public constant COOLDOWN = 10 minutes;

    mapping(address => uint256) public lastDrip;

    event Dripped(address indexed to, uint256 baseAmount, uint256 quoteAmount);

    error CoolingDown(uint256 availableAt);
    error FaucetEmpty();

    constructor(ERC20 pETH_, ERC20 pUSD_) {
        pETH = pETH_;
        pUSD = pUSD_;
    }

    function drip() external {
        uint256 next = nextDripAt(msg.sender);
        if (block.timestamp < next) revert CoolingDown(next);
        if (pETH.balanceOf(address(this)) < BASE_DRIP || pUSD.balanceOf(address(this)) < QUOTE_DRIP) revert FaucetEmpty();
        lastDrip[msg.sender] = block.timestamp;
        pETH.transfer(msg.sender, BASE_DRIP);
        pUSD.transfer(msg.sender, QUOTE_DRIP);
        emit Dripped(msg.sender, BASE_DRIP, QUOTE_DRIP);
    }

    function nextDripAt(address who) public view returns (uint256) {
        uint256 last = lastDrip[who];
        return last == 0 ? 0 : last + COOLDOWN;
    }
}
