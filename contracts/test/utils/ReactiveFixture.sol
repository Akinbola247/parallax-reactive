// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Diamond} from "../../src/diamond/Diamond.sol";
import {IDiamond} from "../../src/diamond/interfaces/IDiamond.sol";
import {DiamondCutFacet} from "../../src/diamond/facets/DiamondCutFacet.sol";
import {DiamondLoupeFacet} from "../../src/diamond/facets/DiamondLoupeFacet.sol";
import {OwnershipFacet} from "../../src/diamond/facets/OwnershipFacet.sol";
import {LibReactive} from "../../src/reactive/libraries/LibReactive.sol";
import {ParallaxCuts} from "../../src/deploy/ParallaxCuts.sol";
import {MockSystemContract} from "../mocks/MockSystemContract.sol";

/// @notice ABI of the reactive diamond. Declared locally so this fixture compiles
///         under solc 0.8.26 alongside Uniswap's PoolManager (reactive-lib-omni
///         itself needs >= 0.8.29; its facets are deployed from artifacts).
interface IParallaxReactive {
    struct LogRecord {
        uint256 chainId;
        address contractAddress;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
        bytes data;
        uint256 blockNumber;
        uint256 opCode;
        uint256 blockHash;
        uint256 txHash;
        uint256 logIndex;
    }

    function react(LogRecord calldata log_) external;
    function pay(uint256 amount) external;
    function _SERVICE_PROVIDER() external view returns (address);
    function owner() external view returns (address);
    function facetAddresses() external view returns (address[] memory);
    function subscribe() external;
    function unsubscribe() external;
    function setDestination(uint256 chainId, address hook, uint64 gasLimit) external;
    function setThreshold(uint24 thresholdTicks) external;
    function setClock(uint64 anchorBlock, uint64 anchorTimestampMs, uint32 blockTimeMs) external;
    function setPaused(bool paused) external;
    function coverDebt() external;
    function withdraw(address payable to, uint256 amount) external;
    function reactiveConfig()
        external
        view
        returns (
            LibReactive.Origin memory origin,
            LibReactive.Destination memory destination,
            LibReactive.Clock memory clock,
            uint24 thresholdTicks,
            bool paused,
            bool subscribed
        );
    function reactiveState() external view returns (LibReactive.State memory);
}

/// @notice Mirror of ParallaxReactiveInit.InitArgs for abi encoding.
struct ReactiveInitArgs {
    LibReactive.Origin origin;
    LibReactive.Destination destination;
    LibReactive.Clock clock;
    uint24 thresholdTicks;
    bool subscribe;
}

interface IReactiveInit {
    function init(ReactiveInitArgs calldata a) external;
}

abstract contract ReactiveFixture is Test {
    address internal constant SYSTEM = 0x8888888888888888888888888888888888888888;
    uint256 internal constant BASE_SEPOLIA = 84532;
    uint256 internal constant UNICHAIN_SEPOLIA = 1301;
    uint256 internal constant SWAP_TOPIC0 = LibReactive.V4_SWAP_TOPIC0;
    address internal constant ORIGIN_POOL_MANAGER = 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408;
    bytes32 internal constant ORIGIN_POOL_ID = keccak256("parallax reference pool");
    uint64 internal constant ANCHOR_BLOCK = 64_407_432;
    uint64 internal constant ANCHOR_MS = 1_795_803_355_200;

    address internal reactiveOwner = makeAddr("reactiveOwner");
    MockSystemContract internal sys;
    IParallaxReactive internal reactive;

    function _setUpReactive(address destHook, bool baseIsCurrency0) internal {
        _setUpReactiveWithPool(destHook, baseIsCurrency0, ORIGIN_POOL_ID);
    }

    function _setUpReactiveWithPool(address destHook, bool baseIsCurrency0, bytes32 poolId) internal {
        vm.etch(SYSTEM, address(new MockSystemContract()).code);
        sys = MockSystemContract(payable(SYSTEM));

        ParallaxCuts.CoreFacets memory core = ParallaxCuts.CoreFacets(
            address(new DiamondCutFacet()), address(new DiamondLoupeFacet()), address(new OwnershipFacet())
        );
        ParallaxCuts.ReactiveFacets memory f = ParallaxCuts.ReactiveFacets(
            deployCode("ReactFacet.sol:ReactFacet"), deployCode("ReactiveConfigFacet.sol:ReactiveConfigFacet")
        );
        address init = deployCode("ParallaxReactiveInit.sol:ParallaxReactiveInit");
        ReactiveInitArgs memory a = ReactiveInitArgs({
            origin: LibReactive.Origin(BASE_SEPOLIA, ORIGIN_POOL_MANAGER, poolId, baseIsCurrency0),
            destination: LibReactive.Destination(UNICHAIN_SEPOLIA, destHook, 300_000),
            clock: LibReactive.Clock(ANCHOR_BLOCK, ANCHOR_MS, 200),
            thresholdTicks: 10,
            subscribe: true
        });
        IDiamond.FacetCut[] memory cuts = ParallaxCuts.reactiveCuts(core, f);
        // funded at deployment, as on Lasna: the initialiser must accept msg.value
        vm.deal(address(this), address(this).balance + 1 ether);
        reactive = IParallaxReactive(
            address(new Diamond{value: 1 ether}(reactiveOwner, cuts, init, abi.encodeCall(IReactiveInit.init, (a))))
        );
    }

    function _swapLog(bytes32 poolId, int24 tick, uint256 blockNumber, uint256 txHash)
        internal
        pure
        returns (IParallaxReactive.LogRecord memory)
    {
        return IParallaxReactive.LogRecord({
            chainId: BASE_SEPOLIA,
            contractAddress: ORIGIN_POOL_MANAGER,
            topic0: SWAP_TOPIC0,
            topic1: uint256(poolId),
            topic2: uint256(uint160(address(0xBEEF))),
            topic3: 0,
            data: abi.encode(int128(-1e18), int128(3000e18), uint160(4339505179874779489431521786), uint128(1e22), tick, uint24(500)),
            blockNumber: blockNumber,
            opCode: 3,
            blockHash: 1,
            txHash: txHash,
            logIndex: 0
        });
    }

    function _react(IParallaxReactive.LogRecord memory log_) internal {
        vm.prank(SYSTEM);
        reactive.react(log_);
    }
}
