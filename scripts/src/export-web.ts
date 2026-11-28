/** Copies contracts/deployments/*.json into web/src/data/deployments.json. */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./config.js";

const dir = resolve(ROOT, "contracts/deployments");
const read = (n: string) => (existsSync(resolve(dir, `${n}.json`)) ? JSON.parse(readFileSync(resolve(dir, `${n}.json`), "utf8")) : undefined);
const origin = read("base-sepolia");
const reactive = read("lasna");
const hook = read("unichain-sepolia");
const extra = existsSync(resolve(dir, "txs.json")) ? JSON.parse(readFileSync(resolve(dir, "txs.json"), "utf8")) : undefined;
const faucet = read("base-faucet");
const out = { deployed: Boolean(origin && reactive && hook), network: "testnet", origin, reactive, hook, faucet, txs: extra };
writeFileSync(resolve(ROOT, "web/src/data/deployments.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`web deployments: deployed=${out.deployed}`);
