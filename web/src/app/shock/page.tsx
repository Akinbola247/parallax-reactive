import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { ShockConsole } from "@/components/ShockConsole";

export const metadata: Metadata = { title: "Fire a shock" };

export default function ShockPage() {
  return (
    <>
      <PageHead index="00" kicker="Try it" title={<>Move the price on Base. <em>Watch Unichain find out.</em></>}>
        <p>
          Connect any injected wallet (MetaMask works) and send a real swap to the Base Sepolia reference pool. The page then follows your
          transaction through Reactive Lasna to the Parallax hook on Unichain Sepolia, timing each stage. When the callback lands, it shows the
          fee each pool would now charge an arbitrageur. All you need is a little Base Sepolia ETH for gas. Test tokens come from the faucet in
          step 03.
        </p>
      </PageHead>
      <div className="wrap page-body">
        <ShockConsole />
      </div>
    </>
  );
}
