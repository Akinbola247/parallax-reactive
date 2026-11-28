import type { Metadata } from "next";
import { PageHead } from "@/components/PageHead";
import { Contracts } from "@/components/Contracts";
import { deployments } from "@/lib/data";

export const metadata: Metadata = { title: "Contracts" };

export default function ContractsPage() {
  const d = deployments;
  return (
    <>
      <PageHead index="05" kicker="Contracts" title={<>Deployed on <em>three networks</em></>}>
        <p>
          The reactive contract runs on Reactive Lasna, the hook and both pools run on Unichain Sepolia, and the reference pool runs on Base
          Sepolia. Third-party addresses (Uniswap v4, the Reactive callback proxy, the system contract) were checked against the official docs
          and on-chain with <code className="inline">cast code</code>.
        </p>
      </PageHead>
      <div className="wrap page-body" style={{ display: "grid", gap: 28 }}>
        <Contracts />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Pool</th>
                <th>Network</th>
                <th>Pool id</th>
                <th>Fee</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Reference pETH/pUSD</td>
                <td className="num">Base Sepolia</td>
                <td className="num" style={{ wordBreak: "break-all", fontSize: 12 }}>
                  {d.origin?.poolId ?? "pending"}
                </td>
                <td className="num">0.05% static, no hook</td>
              </tr>
              <tr>
                <td>Shielded pETH/pUSD</td>
                <td className="num">Unichain Sepolia</td>
                <td className="num" style={{ wordBreak: "break-all", fontSize: 12 }}>
                  {d.hook?.shieldedPoolId ?? "pending"}
                </td>
                <td className="num">dynamic (Parallax)</td>
              </tr>
              <tr>
                <td>Control pETH/pUSD</td>
                <td className="num">Unichain Sepolia</td>
                <td className="num" style={{ wordBreak: "break-all", fontSize: 12 }}>
                  {d.hook?.controlPoolId ?? "pending"}
                </td>
                <td className="num">dynamic, shield off</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="note">
          Source verification: the Unichain Sepolia and Base Sepolia contracts are submitted to Blockscout and the Lasna contracts to Sourcify, as
          the Reactive docs recommend. Explorer links open the address pages, where verification status is shown.
        </p>
      </div>
    </>
  );
}
