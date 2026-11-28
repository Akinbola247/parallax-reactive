/**
 * End-to-end test of the /shock flow on testnet with an injected EIP-1193
 * provider backed by a local key (stand-in for MetaMask). The key is read from
 * the shared secrets file (account index given by --account) and never printed.
 *
 *   npx tsx src/dev/e2e-wallet.ts --url http://localhost:3211/shock/ --account 3
 */
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { createWalletClient, createPublicClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { arg } from "../config.js";

const url = arg("url", "http://localhost:3211/shock/")!;
const index = Number(arg("account", "3"));
const shot = arg("shot", "/tmp/e2e");
const record = arg("record"); // directory: record a 1920x1080 headed video of the flow

const keys = [...readFileSync("/Users/apple/Desktop/multihack/.secrets/evm-wallets.txt", "utf8").matchAll(/Private key:\s*(0x[0-9a-fA-F]{64})/g)].map((m) => m[1]);
const account = privateKeyToAccount(keys[index] as Hex);
const rpc = http("https://sepolia.base.org");
const wallet = createWalletClient({ account, chain: baseSepolia, transport: rpc });
const pub = createPublicClient({ chain: baseSepolia, transport: rpc });

async function main() {
  console.log("account", index, account.address);
  let chainId = "0x1"; // start on the "wrong" chain to exercise the switch
  let authorised = false; // like MetaMask: eth_accounts is empty until the user connects
  const browser = await chromium.launch({ channel: "chrome", headless: !record, args: record ? ["--window-size=1920,1080"] : [] });
  const ctx = await browser.newContext(
    record ? { viewport: { width: 1920, height: 1080 }, recordVideo: { dir: record, size: { width: 1920, height: 1080 } } } : { viewport: { width: 1440, height: 1000 } },
  );
  const page = await ctx.newPage();
  const beat = (ms: number) => (record ? page.waitForTimeout(ms) : Promise.resolve());
  const focus = async (label: string) => {
    if (!record) return;
    await page.evaluate(`document.querySelector("section[aria-label='${label}']")?.scrollIntoView({behavior: "smooth", block: "center"})`);
    await page.waitForTimeout(1200);
  };
  page.on("pageerror", (e) => console.log("pageerror", String(e)));
  await page.exposeFunction("__rpc", async (method: string, params: unknown[]) => {
    switch (method) {
      case "eth_requestAccounts":
        authorised = true;
        return [account.address];
      case "eth_accounts":
        return authorised ? [account.address] : [];
      case "eth_chainId":
        return chainId;
      case "wallet_switchEthereumChain":
        chainId = (params[0] as { chainId: string }).chainId;
        await page.evaluate(`window.__emit("chainChanged", "${chainId}")`);
        return null;
      case "eth_sendTransaction": {
        const tx = params[0] as { to: Hex; data: Hex; value?: Hex; gas?: Hex };
        const hash = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : 0n });
        console.log("  sent", hash);
        return hash;
      }
      default:
        return pub.request({ method: method as never, params: params as never });
    }
  });
  await page.addInitScript(`
    const listeners = {};
    window.__emit = (ev, v) => (listeners[ev] || []).forEach((f) => f(v));
    window.ethereum = {
      isMetaMask: true,
      request: ({ method, params }) => window.__rpc(method, params || []),
      on: (ev, f) => { (listeners[ev] = listeners[ev] || []).push(f); },
      removeListener: (ev, f) => { listeners[ev] = (listeners[ev] || []).filter((x) => x !== f); },
    };
  `);
  await page.goto(url, { waitUntil: "networkidle" });
  await beat(3500);
  const click = async (name: RegExp) => {
    const b = page.getByRole("button", { name });
    await b.waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForFunction((el) => !(el as HTMLButtonElement).disabled, await b.elementHandle(), { timeout: 60_000 });
    await b.click();
    console.log("clicked", name.source);
  };
  await focus("Connect a wallet");
  await click(/Connect wallet/);
  await beat(1500);
  await focus("Switch to Base Sepolia");
  await click(/Switch \/ add Base Sepolia/);
  await page.waitForTimeout(5000);
  await focus("Test tokens");
  await beat(1500);
  const needTokens = await page.getByRole("button", { name: /Get 20 pETH/ }).isEnabled();
  const balances = await page.getByText(/pETH · .* pUSD$/).first().textContent();
  console.log("balances", balances);
  if (needTokens && /^0\.00 pETH/.test(balances ?? "")) {
    await click(/Get 20 pETH/);
    await page.getByText("confirmed").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(5000);
  }
  const approveBtn = page.getByRole("button", { name: /Approve p(USD|ETH)/ });
  if (await approveBtn.count()) {
    await click(/Approve p(USD|ETH)/);
    await page.waitForTimeout(6000);
  }
  await focus("Fire a price shock on the Base reference pool");
  await beat(1500);
  await click(/Fire shock/);
  await focus("Watch the loop close");
  const t0 = Date.now();
  await page.getByText(/ReferenceUpdated · on-chain loop/).waitFor({ timeout: 120_000 });
  console.log("loop closed in UI after", Date.now() - t0, "ms");
  await page.waitForTimeout(5000);
  await beat(4000);
  await focus("Shielded vs control, right now");
  await beat(9000);
  const cells = await page.locator("section[aria-label='Watch the loop close'] .stage-cell").allInnerTexts();
  console.log(cells.map((c) => c.replace(/\n+/g, " | ")).join("\n"));
  const effect = await page.locator("section[aria-label='Shielded vs control, right now'] .readouts").innerText();
  console.log("effect:", effect.replace(/\n+/g, " | "));
  await page.screenshot({ path: `${shot}-shock.png`, fullPage: true });
  await ctx.close();
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
