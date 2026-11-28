import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";

export const metadata: Metadata = { title: "Run it yourself" };
const REPO = "https://github.com/Akinbola247/parallax-reactive";

function Code({ children }: { children: string }) {
  return <pre className="code">{children.trim()}</pre>;
}

export default function DocsPage() {
  return (
    <>
      <PageHead index="06" kicker="Docs" title={<>Run it <em>yourself</em></>}>
        <p>
          Everything needed to rebuild Parallax and repeat the measurements. The repository README has the same steps plus the design notes:{" "}
          <a href={REPO}>{REPO.replace("https://", "")}</a>.
        </p>
      </PageHead>
      <div className="wrap page-body prose">
        <h2>1. Build and test</h2>
        <p>Requires Foundry 1.5 or later, Node 22, jq and bc.</p>
        <Code>{`
git clone ${REPO} && cd parallax-reactive
git submodule update --init      # forge-std, v4-core, v4-periphery, solmate, reactive-lib-omni (pinned)
cd contracts && forge test       # unit, fuzz, v4 PoolManager and full-loop tests
`}</Code>

        <h2>2. Rehearse on forks (no funds needed)</h2>
        <p>
          Three anvil forks run the real Uniswap v4 and Lasna system-contract code. <code className="inline">relay-local</code> stands in for
          Reactive Network between them: it calls <code className="inline">react()</code> while impersonating the system contract and delivers
          the callback while impersonating the proxy. It is for rehearsal only and never produces reported numbers.
        </p>
        <Code>{`
anvil --fork-url https://sepolia.base.org     --port 18545 &
anvil --fork-url https://sepolia.unichain.org --port 18546 &
anvil --fork-url https://lasna-rpc.rnk.dev/   --port 18547 &
# give the three wallets ETH on each fork (anvil_setBalance), then:
BASE_RPC=http://127.0.0.1:18545 UNI_RPC=http://127.0.0.1:18546 LASNA_RPC=http://127.0.0.1:18547 MIN_LREACT=0 ./scripts/deploy-all.sh
cd scripts && npm ci
PARALLAX_NETWORK=fork PARALLAX_DEPLOYMENTS=testnet npm run relay-local
PARALLAX_NETWORK=fork PARALLAX_DEPLOYMENTS=testnet npm run shock -- --ticks 200 --dir up
`}</Code>

        <h2>3. Deploy to testnet</h2>
        <p>
          Put three keys in a gitignored <code className="inline">.env</code> at the repo root. The deployer needs Base Sepolia and Unichain
          Sepolia ETH. <code className="inline">deploy-all.sh</code> converts Base Sepolia ETH to lREACT through the official faucet, or you can
          send Sepolia ETH to <code className="inline">0x9b9BB25f1A81078C544C829c5EB7822d747Cf434</code> (1 ETH = 100 lREACT).
        </p>
        <Code>{`
# .env
DEPLOYER_PK=0x...   # deploys; funds the other two wallets
SHOCK_PK=0x...      # moves the reference price on Base Sepolia
ARB_PK=0x...        # arbitrage bot on Unichain Sepolia

./scripts/deploy-all.sh
`}</Code>
        <ol>
          <li>Base Sepolia: deploys pETH/pUSD, initialises a vanilla v4 pool at 3000 and adds full-range liquidity.</li>
          <li>Lasna: deploys the reactive diamond, funded at construction, subscribed to the pool&apos;s Swap events, and paused.</li>
          <li>
            Unichain Sepolia: deploys the facets, mines a CREATE2 salt for the hook permission bits, deploys the hook diamond, initialises the
            shielded and control pools, and prepays callbacks through <code className="inline">depositTo</code> on the callback proxy.
          </li>
          <li>Lasna: sets the hook as destination and unpauses.</li>
        </ol>

        <h2>4. Shock, arbitrage, measure</h2>
        <Code>{`
cd scripts
npm run shock -- --ticks 150 --dir up            # one shock, prints explorer links
npm run arb-bot                                  # races both Unichain pools
npm run bench -- --n 40 --label latency          # latency benchmark
npm run bench -- --n 12 --with-arb --label arb   # arbitrage race
npm run report -- --in ../data/bench-testnet-latency-latest.json   # writes LATENCY.md
`}</Code>

        <h2>5. This site</h2>
        <Code>{`
cd web && npm ci && npm run dev          # http://localhost:3210
./scripts/publish-pages.sh               # static export to the gh-pages branch
`}</Code>
        <p>
          The site reads Base Sepolia and Unichain Sepolia directly from public RPC endpoints. No keys are involved. Benchmark data for Replay and
          the loop pages is committed in <code className="inline">web/src/data</code>.
        </p>
      </div>
    </>
  );
}
