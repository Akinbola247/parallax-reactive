import type { ReactNode } from "react";
import { Ruler } from "./Ruler";

export function Section({ id, index, title, lede, children }: { id: string; index: string; title: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="section" aria-labelledby={`${id}-title`}>
      <div className="wrap">
        <Ruler ticks={96} major={12} height={10} />
        <div className="section-head" style={{ marginTop: 18 }}>
          <div className="section-index">
            <b>{index}</b> / {id.toUpperCase()}
          </div>
          <div>
            <h2 id={`${id}-title`}>{title}</h2>
            {lede ? <div style={{ marginTop: 12 }}>{lede}</div> : null}
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}
