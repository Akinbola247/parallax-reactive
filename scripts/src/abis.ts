import { parseAbi } from "viem";

export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "function mint(address to, uint256 amount)",
]);

export const poolKeyType =
  "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)" as const;

export const swapRouterAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }",
  "struct TestSettings { bool takeClaims; bool settleUsingBurn; }",
  "function swap(PoolKey key, SwapParams params, TestSettings testSettings, bytes hookData) payable returns (int256 delta)",
]);

export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
]);

export const poolManagerAbi = parseAbi([
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
]);

export const hookAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct Config { uint24 baseFee; uint24 maxFee; uint24 deadbandTicks; uint16 captureBps; uint32 halfLifeMs; bool paused; }",
  "struct Reference { int24 tick; uint160 originSqrtPriceX96; uint64 seq; uint64 originBlock; uint64 originTimestampMs; uint64 reactiveBlock; uint64 reactiveTimestamp; uint64 receivedAt; bytes32 originTxHash; }",
  "struct Telemetry { uint64 loopsClosed; uint64 staleCallbacks; uint64 surgedSwaps; uint64 baseSwaps; uint64 lastLoopLatencyMs; }",
  "function previewFee(PoolKey key, bool zeroForOne) view returns (uint24 fee, int24 gapTicks, bool toward, uint256 decay, int24 poolCanonicalTick)",
  "function shieldConfig() view returns (Config)",
  "function currentReference() view returns (Reference)",
  "function telemetry() view returns (Telemetry)",
  "function owner() view returns (address)",
  "function onReference(address rvmSender, uint64 seq, int24 tick, uint160 originSqrtPriceX96, uint64 originBlock, uint64 originTimestampMs, bytes32 originTxHash, uint64 reactiveBlock, uint64 reactiveTimestamp)",
  "event ReferenceUpdated(uint64 indexed seq, int24 tick, uint160 originSqrtPriceX96, uint64 originBlock, uint64 originTimestampMs, bytes32 indexed originTxHash, uint64 reactiveBlock, uint64 reactiveTimestamp, uint64 destTimestamp, uint64 loopLatencyMs)",
  "event ShieldDecision(bytes32 indexed poolId, bool zeroForOne, int256 amountSpecified, int24 poolTick, int24 gapTicks, bool toward, uint24 fee, uint256 decay, uint64 refSeq)",
  "event StaleReferenceIgnored(uint64 indexed seq, uint64 currentSeq)",
]);

export const reactiveAbi = parseAbi([
  "struct LogRecord { uint256 chainId; address contractAddress; uint256 topic0; uint256 topic1; uint256 topic2; uint256 topic3; bytes data; uint256 blockNumber; uint256 opCode; uint256 blockHash; uint256 txHash; uint256 logIndex; }",
  "struct State { uint64 seq; int24 lastForwardedTick; int24 lastObservedTick; uint160 lastObservedSqrtPriceX96; uint64 lastObservedBlock; bytes32 lastObservedTxHash; bool hasForwarded; uint64 observed; uint64 forwarded; }",
  "function react(LogRecord log_)",
  "function reactiveState() view returns (State)",
  "event SwapObserved(uint64 indexed originBlock, bytes32 indexed originTxHash, int24 tick, uint160 sqrtPriceX96, bool forwarded)",
  "event ReferenceForwarded(uint64 indexed seq, int24 tick, int24 moveTicks, uint64 originBlock, uint64 originTimestampMs, bytes32 indexed originTxHash)",
]);

export const systemAbi = parseAbi([
  "event CallbackRequest(uint256 indexed chainId, address indexed sender, address indexed recipient, uint8 version, bytes configuration)",
  "function debt(address) view returns (uint256)",
  "function reserves(address) view returns (uint256)",
  "function depositTo(address) payable",
]);
