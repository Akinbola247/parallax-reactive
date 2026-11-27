/**
 * The Parallax mark: two identical prisms, one displaced against the other,
 * the way an object shifts when seen from two vantage points. The ink prism is
 * the reference venue, the vermilion prism the local pool; the hairline is the
 * shared baseline both are measured from.
 */
export function Mark({ size = 28, title = "Parallax" }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label={title}>
      <polygon points="4,27 9.5,27 17,5 14,5" fill="var(--ink)" />
      <polygon points="13.5,27 19,27 26.5,5 23.5,5" fill="var(--signal)" />
      <rect x="2" y="29" width="28" height="1" fill="var(--ink)" />
      <rect x="2" y="27" width="1" height="2" fill="var(--ink)" />
      <rect x="29" y="27" width="1" height="2" fill="var(--ink)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <Mark />
      <span
        style={{
          fontWeight: 600,
          fontSize: 15,
          letterSpacing: "0.22em",
          textTransform: "uppercase",
        }}
      >
        Parallax
      </span>
    </span>
  );
}
