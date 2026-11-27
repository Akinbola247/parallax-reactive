import { deployments } from "@/lib/data";
import { EXPLORER, short } from "@/lib/format";

const HOOK_FACETS = [
  ["DiamondCutFacet", "diamondCutFacet", "EIP-2535 upgrades (owner only)"],
  ["DiamondLoupeFacet", "diamondLoupeFacet", "facets(), facetAddress(), ERC-165"],
  ["OwnershipFacet", "ownershipFacet", "ERC-173 owner"],
  ["HookFacet", "hookFacet", "afterInitialize, beforeSwap (dynamic fee override), previewFee"],
  ["ShieldConfigFacet", "shieldConfigFacet", "fee curve, half-life, pause, trusted reactive sender"],
  ["CallbackReceiverFacet", "callbackReceiverFacet", "onReference (proxy + sender checks), pay, coverDebt"],
  ["TelemetryFacet", "telemetryFacet", "currentReference, telemetry, referenceAge"],
] as const;
const REACTIVE_FACETS = [
  ["DiamondCutFacet", "diamondCutFacet", "EIP-2535 upgrades (owner only)"],
  ["DiamondLoupeFacet", "diamondLoupeFacet", "introspection"],
  ["OwnershipFacet", "ownershipFacet", "ERC-173 owner"],
  ["ReactFacet", "reactFacet", "react(LogRecord), pay() for the system contract"],
  ["ReactiveConfigFacet", "reactiveConfigFacet", "subscribe/unsubscribe, destination, threshold, origin clock"],
] as const;

function Addr({ a, href }: { a?: string | number | boolean; href: (x: string) => string }) {
  if (typeof a !== "string") return <span className="num" style={{ color: "var(--ink-3)" }}>pending deployment</span>;
  return (
    <a className="num" href={href(a)} target="_blank" rel="noreferrer">
      {short(a, 8)} ↗
    </a>
  );
}

export function Contracts() {
  const d = deployments;
  const rows: [string, string, string | undefined, (x: string) => string][] = [
    ["Hook diamond", "Unichain Sepolia · 1301", d.hook?.hook, EXPLORER.uniAddr],
    ["Reactive diamond", "Reactive Lasna · 5318007", d.reactive?.diamond, EXPLORER.lasnaAddr],
    ["Reference pool PoolManager", "Base Sepolia · 84532", d.origin?.poolManager, EXPLORER.baseAddr],
    ["pETH (origin)", "Base Sepolia", d.origin?.pETH, EXPLORER.baseAddr],
    ["pUSD (origin)", "Base Sepolia", d.origin?.pUSD, EXPLORER.baseAddr],
    ["pETH (destination)", "Unichain Sepolia", d.hook?.pETH as string | undefined, EXPLORER.uniAddr],
    ["pUSD (destination)", "Unichain Sepolia", d.hook?.pUSD as string | undefined, EXPLORER.uniAddr],
    ["Callback proxy", "Unichain Sepolia", "0x775c9B990ADe401060B78D0e98684eEf8d2466C1", EXPLORER.uniAddr],
  ];
  return (
    <div style={{ display: "grid", gap: 28 }}>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Contract</th>
              <th>Network</th>
              <th>Address</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([n, net, a, href]) => (
              <tr key={n}>
                <td>{n}</td>
                <td className="num" style={{ fontSize: 12.5, color: "var(--ink-2)" }}>
                  {net}
                </td>
                <td>
                  <Addr a={a} href={href} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid-2">
        {[
          { title: "Hook diamond facets · Unichain", facets: HOOK_FACETS, src: d.hook as Record<string, unknown> | undefined, href: EXPLORER.uniAddr },
          { title: "Reactive diamond facets · Lasna", facets: REACTIVE_FACETS, src: d.reactive as Record<string, unknown> | undefined, href: EXPLORER.lasnaAddr },
        ].map((g) => (
          <div key={g.title} className="panel">
            <div className="panel-head">
              <span className="eyebrow">{g.title}</span>
            </div>
            <div className="table-wrap">
              <table className="data">
                <tbody>
                  {g.facets.map(([name, key, role]) => (
                    <tr key={name}>
                      <td style={{ width: "34%" }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{name}</div>
                        <Addr a={g.src?.[key] as string | undefined} href={g.href} />
                      </td>
                      <td style={{ color: "var(--ink-2)", fontSize: 13 }}>{role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
