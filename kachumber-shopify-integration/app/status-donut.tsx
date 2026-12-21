// Order status ring: one whole (all orders in range), split into stages that
// don't overlap. The legend beside it carries every name, count and share, so
// the ring is read at a glance and the figures are read from the list.

export type StatusPart = { key: string; label: string; count: number; tone: string; href?: string };

const R = 80;           // ring radius
const STROKE = 22;      // ring thickness
const GAP = 2;          // surface gap between segments (px of arc)
const MIN_ARC = 2.5;    // a non-zero part stays visible as a sliver
const C = 2 * Math.PI * R;

export default function StatusDonut({ parts, total }: { parts: StatusPart[]; total: number }) {
  const shown = parts.filter((p) => p.count > 0);
  const sum = shown.reduce((s, p) => s + p.count, 0);
  const pct = (c: number) => (sum ? (c / sum) * 100 : 0);
  const share = (c: number) => { const v = pct(c); return v > 0 && v < 1 ? "<1%" : `${Math.round(v)}%`; };

  // Arc lengths: proportional, with tiny parts lifted to MIN_ARC and the rest scaled down to fit.
  const raw = shown.map((p) => (p.count / Math.max(sum, 1)) * C);
  const lifted = raw.map((a) => Math.max(a, MIN_ARC + GAP));
  const extra = lifted.reduce((s, a) => s + a, 0) - C;
  const bigTotal = lifted.filter((a, i) => a === raw[i]).reduce((s, a) => s + a, 0);
  const arcs = lifted.map((a, i) => (a === raw[i] && bigTotal > 0 ? a - (extra * a) / bigTotal : a));

  let offset = 0;
  const segments = shown.map((p, i) => {
    const len = arcs[i];
    const seg = { ...p, dash: Math.max(len - (shown.length > 1 ? GAP : 0), 0.01), offset };
    offset += len;
    return seg;
  });

  const label = `Order status: ${shown.map((p) => `${p.label} ${p.count.toLocaleString("en-IN")} (${share(p.count)})`).join(", ")}`;

  return <div className="donutWrap">
    <div className="donut">
      <svg viewBox="0 0 200 200" role="img" aria-label={label}>
        <circle cx="100" cy="100" r={R} fill="none" stroke="var(--track)" strokeWidth={STROKE} />
        {segments.map((s) => <circle key={s.key} className={`seg tone-${s.tone}`} cx="100" cy="100" r={R} fill="none"
          strokeWidth={STROKE} strokeDasharray={`${s.dash} ${C - s.dash}`} strokeDashoffset={-s.offset}
          transform="rotate(-90 100 100)">
          <title>{`${s.label}: ${s.count.toLocaleString("en-IN")} (${share(s.count)})`}</title>
        </circle>)}
      </svg>
      <div className="donutCenter" aria-hidden="true">
        <div className="donutTotal">{total.toLocaleString("en-IN")}</div>
        <div className="donutCaption">Orders</div>
      </div>
    </div>
    <ul className="legend">
      {parts.map((p) => {
        const inner = <>
          <span className={`dot tone-${p.tone}`} aria-hidden="true" />
          <span className="legendName">{p.label}</span>
          <span className="legendCount">{p.count.toLocaleString("en-IN")}</span>
          <span className="legendShare">{p.count ? share(p.count) : "—"}</span>
        </>;
        return <li key={p.key} className={p.count ? "" : "zero"}>{p.href && p.count ? <a href={p.href}>{inner}</a> : <span className="legendRow">{inner}</span>}</li>;
      })}
    </ul>
  </div>;
}
