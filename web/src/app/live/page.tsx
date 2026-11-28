import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Instrument } from "@/components/Instrument";

export const metadata: Metadata = { title: "Live monitor" };

export default function LivePage() {
  return (
    <>
      <PageHead index="01" kicker="Live" title={<>Shielded and control, <em>side by side</em></>}>
        <p>
          Two Unichain Sepolia pools with the same pair, the same liquidity and the same hook. The control pool has the shield switched off.
          <b> Live</b> reads Base Sepolia and Unichain Sepolia directly from public RPC endpoints every 3 seconds. <b>Replay</b> plays back the
          committed testnet benchmark. Each vermilion tick on the time axis is a Reactive callback landing.
        </p>
      </PageHead>
      <div className="wrap page-body">
        <Instrument />
      </div>
    </>
  );
}
