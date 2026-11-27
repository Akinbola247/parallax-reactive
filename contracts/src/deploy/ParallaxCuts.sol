// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IDiamond} from "../diamond/interfaces/IDiamond.sol";

/// @title ParallaxCuts
/// @notice Single source of truth for which selectors each facet contributes to
///         the two Parallax diamonds. Used by the deploy scripts and the tests.
library ParallaxCuts {
    struct CoreFacets {
        address cut;
        address loupe;
        address ownership;
    }

    struct HookFacets {
        address hook;
        address config;
        address callback;
        address telemetry;
    }

    struct ReactiveFacets {
        address react;
        address config;
    }

    function _sel(string memory sig) private pure returns (bytes4) {
        return bytes4(keccak256(bytes(sig)));
    }

    function _cut(address facet, bytes4[] memory sels) private pure returns (IDiamond.FacetCut memory) {
        return IDiamond.FacetCut({facetAddress: facet, action: IDiamond.FacetCutAction.Add, functionSelectors: sels});
    }

    function coreSelectors()
        internal
        pure
        returns (bytes4[] memory cut, bytes4[] memory loupe, bytes4[] memory ownership)
    {
        cut = new bytes4[](1);
        cut[0] = _sel("diamondCut((address,uint8,bytes4[])[],address,bytes)");

        loupe = new bytes4[](5);
        loupe[0] = _sel("facets()");
        loupe[1] = _sel("facetFunctionSelectors(address)");
        loupe[2] = _sel("facetAddresses()");
        loupe[3] = _sel("facetAddress(bytes4)");
        loupe[4] = _sel("supportsInterface(bytes4)");

        ownership = new bytes4[](2);
        ownership[0] = _sel("transferOwnership(address)");
        ownership[1] = _sel("owner()");
    }

    function hookCuts(CoreFacets memory core, HookFacets memory f)
        internal
        pure
        returns (IDiamond.FacetCut[] memory cuts)
    {
        (bytes4[] memory cutSel, bytes4[] memory loupeSel, bytes4[] memory ownSel) = coreSelectors();

        bytes4[] memory hookSel = new bytes4[](3);
        hookSel[0] = _sel("afterInitialize(address,(address,address,uint24,int24,address),uint160,int24)");
        hookSel[1] = _sel("beforeSwap(address,(address,address,uint24,int24,address),(bool,int256,uint160),bytes)");
        hookSel[2] = _sel("previewFee((address,address,uint24,int24,address),bool)");

        bytes4[] memory cfgSel = new bytes4[](9);
        cfgSel[0] = _sel("setConfig((uint24,uint24,uint24,uint16,uint32,bool))");
        cfgSel[1] = _sel("setPaused(bool)");
        cfgSel[2] = _sel("setPoolShielded(bytes32,bool)");
        cfgSel[3] = _sel("setDefaultShielded(bool)");
        cfgSel[4] = _sel("setReactiveSender(address)");
        cfgSel[5] = _sel("setCallbackProxy(address)");
        cfgSel[6] = _sel("shieldConfig()");
        cfgSel[7] = _sel("poolShield(bytes32)");
        cfgSel[8] = _sel("trustAnchors()");

        bytes4[] memory cbSel = new bytes4[](4);
        cbSel[0] = _sel("onReference(address,uint64,int24,uint160,uint64,uint64,bytes32,uint64,uint64)");
        cbSel[1] = _sel("pay(uint256)");
        cbSel[2] = _sel("coverDebt()");
        cbSel[3] = _sel("withdraw(address,uint256)");

        bytes4[] memory telSel = new bytes4[](3);
        telSel[0] = _sel("currentReference()");
        telSel[1] = _sel("telemetry()");
        telSel[2] = _sel("referenceAge()");

        cuts = new IDiamond.FacetCut[](7);
        cuts[0] = _cut(core.cut, cutSel);
        cuts[1] = _cut(core.loupe, loupeSel);
        cuts[2] = _cut(core.ownership, ownSel);
        cuts[3] = _cut(f.hook, hookSel);
        cuts[4] = _cut(f.config, cfgSel);
        cuts[5] = _cut(f.callback, cbSel);
        cuts[6] = _cut(f.telemetry, telSel);
    }

    function reactiveCuts(CoreFacets memory core, ReactiveFacets memory f)
        internal
        pure
        returns (IDiamond.FacetCut[] memory cuts)
    {
        (bytes4[] memory cutSel, bytes4[] memory loupeSel, bytes4[] memory ownSel) = coreSelectors();

        bytes4[] memory reactSel = new bytes4[](3);
        reactSel[0] = _sel(
            "react((uint256,address,uint256,uint256,uint256,uint256,bytes,uint256,uint256,uint256,uint256,uint256))"
        );
        reactSel[1] = _sel("pay(uint256)");
        reactSel[2] = _sel("_SERVICE_PROVIDER()");

        bytes4[] memory cfgSel = new bytes4[](10);
        cfgSel[0] = _sel("subscribe()");
        cfgSel[1] = _sel("unsubscribe()");
        cfgSel[2] = _sel("setDestination(uint256,address,uint64)");
        cfgSel[3] = _sel("setThreshold(uint24)");
        cfgSel[4] = _sel("setClock(uint64,uint64,uint32)");
        cfgSel[5] = _sel("setPaused(bool)");
        cfgSel[6] = _sel("coverDebt()");
        cfgSel[7] = _sel("withdraw(address,uint256)");
        cfgSel[8] = _sel("reactiveConfig()");
        cfgSel[9] = _sel("reactiveState()");

        cuts = new IDiamond.FacetCut[](5);
        cuts[0] = _cut(core.cut, cutSel);
        cuts[1] = _cut(core.loupe, loupeSel);
        cuts[2] = _cut(core.ownership, ownSel);
        cuts[3] = _cut(f.react, reactSel);
        cuts[4] = _cut(f.config, cfgSel);
    }
}
