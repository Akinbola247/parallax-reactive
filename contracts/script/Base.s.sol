// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";

/// @notice Shared constants, verified against official docs and on-chain code on 2026-11-27.
abstract contract ParallaxScriptBase is Script {
    // chains
    uint256 internal constant BASE_SEPOLIA = 84532;
    uint256 internal constant UNICHAIN_SEPOLIA = 1301;
    uint256 internal constant LASNA = 5318007;

    // Uniswap v4 (developers.uniswap.org/docs/protocols/v4/deployments)
    address internal constant BASE_POOL_MANAGER = 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408;
    address internal constant BASE_MODIFY_LIQUIDITY = 0x37429cD17Cb1454C34E7F50b09725202Fd533039;
    address internal constant BASE_SWAP_ROUTER = 0x8B5bcC363ddE2614281aD875bad385E0A785D3B9;
    address internal constant UNI_POOL_MANAGER = 0x00B036B58a818B1BC34d502D3fE730Db729e62AC;
    address internal constant UNI_MODIFY_LIQUIDITY = 0x5fa728C0A5cfd51BEe4B060773f50554c0C8A7AB;
    address internal constant UNI_SWAP_ROUTER = 0x9140a78c1A137c7fF1c151EC8231272aF78a99A4;

    // Reactive (dev.reactive.network/origins-and-destinations)
    address internal constant UNI_CALLBACK_PROXY = 0x775c9B990ADe401060B78D0e98684eEf8d2466C1;
    address internal constant BASE_CALLBACK_PROXY = 0x476F44b11F5C942c58f4c8E3d0300E5710743585;
    address internal constant SYSTEM_CONTRACT = 0x8888888888888888888888888888888888888888;

    // CREATE2 deployer used by forge for `new X{salt: s}()` during broadcasts
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    // starting price: 3000 pUSD per pETH -> canonical tick 80067
    int24 internal constant START_CANONICAL_TICK = 80_067;

    function _deploymentsPath(string memory name) internal view returns (string memory) {
        return string.concat(vm.projectRoot(), "/deployments/", name, ".json");
    }

    function _log(string memory k, address v) internal pure {
        console2.log(k, v);
    }
}
