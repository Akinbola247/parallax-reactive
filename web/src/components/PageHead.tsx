import type { ReactNode } from "react";
import { Ruler } from "./Ruler";

/** Title block shared by every page: index, title, lede, ruler. */
export function PageHead({ index, kicker, title, children }: { index: string; kicker: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="wrap page-head">
      <div className="section-index" style={{ marginBottom: 14 }}>
        <b>{index}</b> / {kicker.toUpperCase()}
      </div>
      <h1 className="page-title">{title}</h1>
      {children ? <div className="page-lede">{children}</div> : null}
      <div style={{ marginTop: 28 }}>
        <Ruler ticks={120} major={10} height={12} />
      </div>
    </div>
  );
}
