"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Loop, RunKey } from "@/lib/loops";
import { RUN_LABEL } from "@/lib/loops";
import { bpsBetween, fmtMs, fmtNum } from "@/lib/format";

export function LoopsTable({ loops }: { loops: Loop[] }) {
  const router = useRouter();
  const runs = Array.from(new Set(loops.map((l) => l.run)));
  const [run, setRun] = useState<RunKey | "all">("all");
  const shown = run === "all" ? loops : loops.filter((l) => l.run === run);
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginBottom: 14 }}>
        <div className="seg" role="group" aria-label="Benchmark run">
          <button aria-pressed={run === "all"} onClick={() => setRun("all")}>
            All {loops.length}
          </button>
          {runs.map((r) => (
            <button key={r} aria-pressed={run === r} onClick={() => setRun(r)} title={RUN_LABEL[r]}>
              {r === "latency" ? "Latency" : r === "arb" ? "Arb · fast" : "Arb · 3 s"}
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>#</th>
              <th>Base time (UTC)</th>
              <th className="r">move</th>
              <th className="r">→ Lasna ms</th>
              <th className="r">→ Unichain ms</th>
              <th className="r">on-chain ms</th>
              <th>run</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id} className="row-link" onClick={() => router.push(`/loops/${l.id}/`)}>
                <td className="num">
                  <Link href={`/loops/${l.id}/`} onClick={(e) => e.stopPropagation()}>
                    {String(l.id).padStart(2, "0")}
                  </Link>
                </td>
                <td className="num" style={{ whiteSpace: "nowrap" }}>
                  {new Date(l.origin.timestampMs).toISOString().slice(5, 19).replace("T", " ")}
                </td>
                <td className="r num">
                  {l.dir === "up" ? "+" : "−"}
                  {fmtNum(Math.abs(bpsBetween(l.toTick, l.fromTick)), 0)} bp
                </td>
                <td className="r num">{fmtMs(l.observer.reactive)}</td>
                <td className="r num">{fmtMs(l.observer.destination)}</td>
                <td className="r num">{fmtMs(l.chain.destination)}</td>
                <td style={{ fontSize: 12.5, color: "var(--ink-2)", whiteSpace: "nowrap" }}>{RUN_LABEL[l.run].split(",")[0]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
