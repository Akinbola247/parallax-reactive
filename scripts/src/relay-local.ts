/**
 * relay-local: REHEARSAL ONLY. Emulates Reactive Network between three anvil
 * forks (Base Sepolia, Lasna, Unichain Sepolia) so the full stack can be
 * exercised before testnet funds arrive. It is never used for reported latency.
 *
 *  Base fork Swap log -> react() on the Lasna fork (impersonating the system
 *  contract) -> CallbackRequest -> onReference() on the Unichain fork
 *  (impersonating the callback proxy, injecting the reactive contract address).
 */
import { createWalletClient, decodeAbiParameters, decodeEventLog, http, type Address, type Hex } from "viem";
import { ADDR, MODE, RPC, clients, deployments, lasna, unichainSepolia, sleep } from "./config.js";
import { poolManagerAbi, reactiveAbi, systemAbi } from "./abis.js";
import { originPool } from "./pools.js";

if (MODE !== "fork") throw new Error("relay-local only runs with PARALLAX_NETWORK=fork");

async function impersonate(url: string, who: Address) {
  const call = (method: string, params: unknown[]) =>
    fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  await call("anvil_impersonateAccount", [who]);
  await call("anvil_setBalance", [who, "0x56BC75E2D63100000"]);
}

async function main() {
  const o = originPool();
  const r = deployments.reactive();
  const h = deployments.hook();
  await impersonate(RPC.lasna, ADDR.system);
  await impersonate(RPC.uni, h.callbackProxy);
  const sys = createWalletClient({ account: ADDR.system, chain: lasna, transport: http(RPC.lasna) });
  const proxy = createWalletClient({ account: h.callbackProxy, chain: unichainSepolia, transport: http(RPC.uni) });

  let from = (await clients.base.getBlockNumber()) + 1n;
  console.log(`relay-local: watching ${o.id} on the Base fork from block ${from}`);
  for (;;) {
    const head = await clients.base.getBlockNumber();
    if (head >= from) {
      const logs = await clients.base.getLogs({
        address: deployments.origin().poolManager,
        event: poolManagerAbi[0],
        args: { id: o.id },
        fromBlock: from,
        toBlock: head,
      });
      for (const log of logs) {
        const raw = log as unknown as { topics: Hex[]; data: Hex };
        const record = {
          chainId: 84532n,
          contractAddress: log.address,
          topic0: BigInt(raw.topics[0]),
          topic1: BigInt(raw.topics[1]),
          topic2: BigInt(raw.topics[2]),
          topic3: 0n,
          data: raw.data,
          blockNumber: log.blockNumber!,
          opCode: BigInt(raw.topics.length),
          blockHash: BigInt(log.blockHash!),
          txHash: BigInt(log.transactionHash!),
          logIndex: BigInt(log.logIndex!),
        };
        const reactHash = await sys.writeContract({ address: r.diamond, abi: reactiveAbi, functionName: "react", args: [record], gas: 900_000n });
        const rc = await clients.lasna.waitForTransactionReceipt({ hash: reactHash });
        for (const l of rc.logs) {
          if (l.address.toLowerCase() !== ADDR.system.toLowerCase()) continue;
          try {
            const ev = decodeEventLog({ abi: systemAbi, data: l.data, topics: l.topics });
            if (ev.eventName !== "CallbackRequest") continue;
            const [cfg] = decodeAbiParameters(
              [{ type: "tuple", components: [{ type: "uint256" }, { type: "address" }, { type: "uint64" }, { type: "bytes" }] }],
              ev.args.configuration,
            ) as unknown as [[bigint, Address, bigint, Hex]];
            const [, recipient, gasLimit, payload] = cfg;
            // inject the requesting reactive contract into the first argument
            const injected = (payload.slice(0, 10) + r.diamond.slice(2).toLowerCase().padStart(64, "0") + payload.slice(74)) as Hex;
            const cbHash = await proxy.sendTransaction({ to: recipient, data: injected, gas: gasLimit });
            const cb = await clients.uni.waitForTransactionReceipt({ hash: cbHash });
            console.log(`loop: base ${log.transactionHash} -> lasna ${reactHash} -> unichain ${cbHash} (${cb.status})`);
          } catch {
            /* other system events */
          }
        }
      }
      from = head + 1n;
    }
    await sleep(200);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
