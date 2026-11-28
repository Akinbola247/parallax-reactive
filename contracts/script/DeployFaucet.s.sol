// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {console2} from "forge-std/Script.sol";
import {ERC20} from "solmate/src/tokens/ERC20.sol";
import {ParallaxToken} from "../src/tokens/ParallaxToken.sol";
import {ParallaxFaucet} from "../src/tokens/ParallaxFaucet.sol";
import {ParallaxScriptBase} from "./Base.s.sol";

/// @notice Base Sepolia: in-app faucet for the site's "fire a shock" flow.
contract DeployFaucet is ParallaxScriptBase {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        string memory originPath = _deploymentsPath("base-sepolia");
        string memory origin = vm.readFile(originPath);
        ParallaxToken pETH = ParallaxToken(vm.parseJsonAddress(origin, ".pETH"));
        ParallaxToken pUSD = ParallaxToken(vm.parseJsonAddress(origin, ".pUSD"));

        vm.startBroadcast(pk);
        ParallaxFaucet faucet = new ParallaxFaucet(ERC20(address(pETH)), ERC20(address(pUSD)));
        pETH.mint(address(faucet), 100_000e18);
        pUSD.mint(address(faucet), 300_000_000e18);
        vm.stopBroadcast();

        string memory k = "faucet";
        vm.serializeUint(k, "chainId", block.chainid);
        string memory json = vm.serializeAddress(k, "faucet", address(faucet));
        vm.writeJson(json, _deploymentsPath("base-faucet"));
        console2.log("faucet", address(faucet));
    }
}
