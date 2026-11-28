// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ParallaxToken} from "../src/tokens/ParallaxToken.sol";
import {ParallaxFaucet} from "../src/tokens/ParallaxFaucet.sol";

contract FaucetTest is Test {
    ParallaxToken eth;
    ParallaxToken usd;
    ParallaxFaucet faucet;
    address alice = makeAddr("alice");

    function setUp() public {
        eth = new ParallaxToken("Parallax ETH", "pETH", address(this));
        usd = new ParallaxToken("Parallax USD", "pUSD", address(this));
        faucet = new ParallaxFaucet(eth, usd);
        eth.mint(address(faucet), 100e18);
        usd.mint(address(faucet), 300_000e18);
    }

    function test_dripAndCooldownByTimestamp() public {
        vm.warp(1_800_000_000);
        vm.prank(alice);
        faucet.drip();
        assertEq(eth.balanceOf(alice), 20e18);
        assertEq(usd.balanceOf(alice), 60_000e18);

        // many blocks, little time: still cooling down
        vm.roll(block.number + 5_000);
        vm.warp(block.timestamp + 599);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ParallaxFaucet.CoolingDown.selector, 1_800_000_000 + 600));
        faucet.drip();

        vm.warp(block.timestamp + 1);
        vm.prank(alice);
        faucet.drip();
        assertEq(eth.balanceOf(alice), 40e18);
    }

    function test_empty() public {
        for (uint256 i; i < 5; ++i) {
            vm.prank(address(uint160(1000 + i)));
            faucet.drip();
        }
        vm.prank(alice);
        vm.expectRevert(ParallaxFaucet.FaucetEmpty.selector);
        faucet.drip();
    }

    function test_onlyMinterMints() public {
        vm.prank(alice);
        vm.expectRevert(ParallaxToken.NotMinter.selector);
        eth.mint(alice, 1);
    }
}
