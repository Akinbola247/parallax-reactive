/** Tick-mark ruler: the recurring motif of the instrument. Pure decoration (aria-hidden). */
export function Ruler({ ticks = 120, major = 10, height = 14, accentAt }: { ticks?: number; major?: number; height?: number; accentAt?: number }) {
  const w = 1000;
  const step = w / ticks;
  const lines = [];
  for (let i = 0; i <= ticks; i++) {
    const isMajor = i % major === 0;
    const h = isMajor ? height : i % (major / 2) === 0 ? height * 0.6 : height * 0.35;
    lines.push(
      <line
        key={i}
        x1={i * step}
        x2={i * step}
        y1={height}
        y2={height - h}
        stroke={accentAt === i ? "var(--signal)" : "var(--rule-strong)"}
        strokeWidth={accentAt === i ? 2 : 1}
        vectorEffect="non-scaling-stroke"
      />,
    );
  }
  return (
    <svg aria-hidden width="100%" height={height + 1} viewBox={`0 0 ${w} ${height + 1}`} preserveAspectRatio="none" style={{ display: "block" }}>
      {lines}
      <line x1={0} x2={w} y1={height + 0.5} y2={height + 0.5} stroke="var(--rule-strong)" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
