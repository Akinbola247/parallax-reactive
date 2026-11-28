const DIAMONDS = [
  {
    chain: "Reactive Lasna · 5318007",
    name: "Reactive diamond",
    callers: [
      ["System contract 0x8888…8888", "react(LogRecord), pay()"],
      ["Owner", "diamondCut, config"],
    ],
    facets: [
      ["ReactFacet", "react · pay · _SERVICE_PROVIDER", true],
      ["ReactiveConfigFacet", "subscribe · unsubscribe · setDestination · setThreshold · setClock · setPaused · coverDebt · views", false],
      ["DiamondCutFacet", "diamondCut", false],
      ["DiamondLoupeFacet", "facets · facetAddress · supportsInterface …", false],
      ["OwnershipFacet", "owner · transferOwnership", false],
    ],
    storage: "LibReactive.Storage: origin, destination, clock, state, threshold",
  },
  {
    chain: "Unichain Sepolia · 1301",
    name: "Hook diamond",
    callers: [
      ["v4 PoolManager", "afterInitialize, beforeSwap"],
      ["Reactive callback proxy", "onReference, pay"],
    ],
    facets: [
      ["HookFacet", "afterInitialize · beforeSwap · previewFee", true],
      ["CallbackReceiverFacet", "onReference · pay · coverDebt · withdraw", true],
      ["ShieldConfigFacet", "setConfig · setPoolShielded · setReactiveSender · setPaused · views", false],
      ["TelemetryFacet", "currentReference · telemetry · referenceAge", false],
      ["DiamondCutFacet · DiamondLoupeFacet · OwnershipFacet", "EIP-2535 core", false],
    ],
    storage: "LibShield.Storage: config, reference, pools, telemetry, trust anchors",
  },
] as const;

function Rhombus() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
      <polygon points="11,1 21,11 11,21 1,11" fill="none" stroke="var(--ink)" strokeWidth="1.5" />
      <polygon points="11,6 16,11 11,16 6,11" fill="var(--signal)" />
    </svg>
  );
}

/** Both diamonds: who calls them, which facet handles what. */
export function DiamondDiagram() {
  return (
    <div className="grid-2">
      {DIAMONDS.map((d) => (
        <div key={d.name} className="panel">
          <div className="panel-head">
            <span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>
              <Rhombus />
              <h3>{d.name}</h3>
            </span>
            <span className="eyebrow">{d.chain}</span>
          </div>
          <div className="panel-body" style={{ display: "grid", gap: 14 }}>
            <div>
              <div className="readout-label">Called by</div>
              {d.callers.map(([who, what]) => (
                <div key={who} className="num" style={{ fontSize: 12.5, display: "flex", gap: 8, alignItems: "baseline", padding: "3px 0" }}>
                  <span style={{ color: "var(--signal-ink)" }}>→</span>
                  <span style={{ color: "var(--ink)" }}>{who}</span>
                  <span style={{ color: "var(--ink-3)" }}>{what}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="readout-label">fallback → delegatecall → facet</div>
              <div style={{ borderLeft: "1px solid var(--rule-strong)", marginLeft: 3 }}>
                {d.facets.map(([name, sels, hot]) => (
                  <div key={name} style={{ display: "grid", gridTemplateColumns: "14px 1fr", alignItems: "start", padding: "6px 0" }}>
                    <span style={{ width: 12, height: 1, background: hot ? "var(--signal)" : "var(--rule-strong)", marginTop: 10 }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{name}</div>
                      <div className="num" style={{ fontSize: 11.5, color: "var(--ink-3)" }}>
                        {sels}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="num" style={{ fontSize: 11.5, color: "var(--ink-2)", borderTop: "1px solid var(--rule)", paddingTop: 10 }}>
              storage · {d.storage}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
