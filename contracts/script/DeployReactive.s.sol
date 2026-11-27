// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {console2} from "forge-std/Script.sol";
import {Diamond} from "../src/diamond/Diamond.sol";
import {IDiamond} from "../src/diamond/interfaces/IDiamond.sol";
import {DiamondCutFacet} from "../src/diamond/facets/DiamondCutFacet.sol";
import {DiamondLoupeFacet} from "../src/diamond/facets/DiamondLoupeFacet.sol";
import {OwnershipFacet} from "../src/diamond/facets/OwnershipFacet.sol";
import {ReactFacet} from "../src/reactive/facets/ReactFacet.sol";
import {ReactiveConfigFacet} from "../src/reactive/facets/ReactiveConfigFacet.sol";
import {ParallaxReactiveInit} from "../src/reactive/ParallaxReactiveInit.sol";
import {LibReactive} from "../src/reactive/libraries/LibReactive.sol";
import {ParallaxCuts} from "../src/deploy/ParallaxCuts.sol";
import {ParallaxScriptBase} from "./Base.s.sol";

/// @notice Reactive Lasna: the reactive diamond. Starts paused when no destination
///         hook is known yet; ConnectReactive wires it up afterwards.
/// env: DEPLOYER_PK, ORIGIN_POOL_ID, ORIGIN_BASE_IS_CURRENCY0, CLOCK_ANCHOR_BLOCK,
///      CLOCK_ANCHOR_MS, [DEST_HOOK], [REACTIVE_FUNDING_WEI], [THRESHOLD_TICKS]
contract DeployReactive is ParallaxScriptBase {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(pk);
        address destHook = vm.envOr("DEST_HOOK", address(0));

        ParallaxReactiveInit.InitArgs memory a = ParallaxReactiveInit.InitArgs({
            origin: LibReactive.Origin({
                chainId: vm.envOr("ORIGIN_CHAIN_ID", BASE_SEPOLIA),
                poolManager: vm.envOr("ORIGIN_POOL_MANAGER", BASE_POOL_MANAGER),
                poolId: vm.envBytes32("ORIGIN_POOL_ID"),
                baseIsCurrency0: vm.envBool("ORIGIN_BASE_IS_CURRENCY0")
            }),
            destination: LibReactive.Destination({
                chainId: vm.envOr("DEST_CHAIN_ID", UNICHAIN_SEPOLIA),
                hook: destHook,
                gasLimit: uint64(vm.envOr("CALLBACK_GAS_LIMIT", uint256(400_000)))
            }),
            clock: LibReactive.Clock({
                anchorBlock: uint64(vm.envUint("CLOCK_ANCHOR_BLOCK")),
                anchorTimestampMs: uint64(vm.envUint("CLOCK_ANCHOR_MS")),
                blockTimeMs: uint32(vm.envOr("ORIGIN_BLOCK_TIME_MS", uint256(200)))
            }),
            thresholdTicks: uint24(vm.envOr("THRESHOLD_TICKS", uint256(10))),
            subscribe: vm.envOr("SUBSCRIBE", true)
        });

        vm.startBroadcast(pk);
        ParallaxCuts.CoreFacets memory core = ParallaxCuts.CoreFacets(
            address(new DiamondCutFacet()), address(new DiamondLoupeFacet()), address(new OwnershipFacet())
        );
        ParallaxCuts.ReactiveFacets memory f =
            ParallaxCuts.ReactiveFacets(address(new ReactFacet()), address(new ReactiveConfigFacet()));
        ParallaxReactiveInit init = new ParallaxReactiveInit();
        IDiamond.FacetCut[] memory cuts = ParallaxCuts.reactiveCuts(core, f);
        Diamond d = new Diamond{value: vm.envOr("REACTIVE_FUNDING_WEI", uint256(0))}(
            deployer, cuts, address(init), abi.encodeCall(ParallaxReactiveInit.init, (a))
        );
        if (destHook == address(0)) {
            ReactiveConfigFacet(payable(address(d))).setPaused(true);
        }
        vm.stopBroadcast();

        string memory o = "reactive";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "diamond", address(d));
        vm.serializeAddress(o, "diamondCutFacet", core.cut);
        vm.serializeAddress(o, "diamondLoupeFacet", core.loupe);
        vm.serializeAddress(o, "ownershipFacet", core.ownership);
        vm.serializeAddress(o, "reactFacet", f.react);
        vm.serializeAddress(o, "reactiveConfigFacet", f.config);
        vm.serializeAddress(o, "init", address(init));
        string memory json = vm.serializeUint(o, "deployBlock", block.number);
        vm.writeJson(json, _deploymentsPath(vm.envOr("REACTIVE_OUT", string("lasna"))));
        console2.log("reactive diamond", address(d));
    }
}

/// @notice Points the reactive diamond at the hook and resumes forwarding.
contract ConnectReactive is ParallaxScriptBase {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address payable reactive = payable(vm.envAddress("REACTIVE_DIAMOND"));
        vm.startBroadcast(pk);
        ReactiveConfigFacet(reactive).setDestination(
            vm.envOr("DEST_CHAIN_ID", UNICHAIN_SEPOLIA),
            vm.envAddress("DEST_HOOK"),
            uint64(vm.envOr("CALLBACK_GAS_LIMIT", uint256(400_000)))
        );
        ReactiveConfigFacet(reactive).setPaused(false);
        vm.stopBroadcast();
    }
}
