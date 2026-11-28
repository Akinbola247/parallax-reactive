import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { LoopsTable } from "@/components/LoopsTable";
import { LoopPlayer } from "@/components/LoopPlayer";
import { loops } from "@/lib/loops";
import Link from "next/link";

export const metadata: Metadata = { title: "Loop explorer" };

export default function LoopsPage() {
  const latest = loops[loops.length - 1];
  return (
    <>
      <PageHead index="02" kicker="Loops" title={<>Every shock, <em>traced across three chains</em></>}>
        <p>
          Each row is one closed loop: a swap on Base Sepolia, the <code className="inline">react()</code> transaction on Reactive Lasna, and the
          callback on Unichain Sepolia. Columns marked → are observer-clock milliseconds after the Base receipt was seen. <i>On-chain</i> is the
          Unichain block time minus the Base block time. Open a row for its three transactions.
        </p>
      </PageHead>
      <div className="wrap page-body" style={{ display: "grid", gap: 28 }}>
        {latest ? (
          <div>
            <LoopPlayer
              title={`Most recent · loop ${String(latest.id).padStart(2, "0")}`}
              loop={{
                origin: { t: 0, hash: latest.origin.hash, block: latest.origin.block },
                reactive: { t: latest.observer.reactive, hash: latest.reactive.hash, block: latest.reactive.block },
                destination: { t: latest.observer.destination, hash: latest.destination.hash, block: latest.destination.block },
                chain: latest.chain,
              }}
            />
            <p className="note" style={{ marginTop: 8 }}>
              <Link href={`/loops/${latest.id}/`}>Open loop {latest.id} →</Link>
            </p>
          </div>
        ) : null}
        <LoopsTable loops={loops} />
      </div>
    </>
  );
}
