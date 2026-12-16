import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Table2, ChartColumn } from 'lucide-react';

/**
 * Small SVG chart kit for the analytics page, following the dataviz method:
 * categorical slots 1–3 validated on the board surface (#f6f8f4), thin columns with 4px rounded ends,
 * 2px surface gaps between stacked segments, hairline grid, hover/focus tooltip, legend, and a table view.
 */
export const SERIES = ['#257de0', '#f47230', '#00b894'] as const;

/** ₹ compact for axes: 950 → ₹950, 12,400 → ₹12K, 1,50,000 → ₹1.5L. Input in paise. */
export function rupeesCompact(paise: number) {
  const r = paise / 100;
  if (r >= 1e7) return `₹${(r / 1e7).toFixed(r >= 1e8 ? 0 : 1)}Cr`;
  if (r >= 1e5) return `₹${(r / 1e5).toFixed(r >= 1e6 ? 0 : 1)}L`;
  if (r >= 1e3) return `₹${Math.round(r / 1e3)}K`;
  return `₹${Math.round(r)}`;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** A column with only its data end rounded; square at the baseline. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h, w / 2);
  if (h <= 0) return '';
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/** Width of an element, kept current, so the SVG draws at true pixels (no stretched text). */
function useWidth(initial = 320) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface ColumnDatum { label: string; title?: string; values: number[] }

export function ColumnChart({ data, series, stacked = true, format, axisFormat = rupeesCompact, labelEvery = 1, height = 200 }: {
  data: ColumnDatum[]; series: { name: string; color: string }[]; stacked?: boolean;
  format: (v: number) => string; axisFormat?: (v: number) => string; labelEvery?: number; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, W] = useWidth();
  const H = height; const padL = 46; const padB = 22; const padT = 8;
  const plotW = W - padL - 4; const plotH = H - padB - padT;
  const maxV = niceMax(Math.max(0, ...data.map((d) => (stacked ? d.values.reduce((s, v) => s + v, 0) : Math.max(...d.values)))));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxV);
  const band = plotW / Math.max(1, data.length);
  const groupW = Math.min(stacked ? 24 : 24 * series.length + 2 * (series.length - 1), band * 0.72);
  const barW = stacked ? groupW : (groupW - 2 * (series.length - 1)) / series.length;
  const y = (v: number) => padT + plotH - (v / maxV) * plotH;
  const h = hover !== null ? data[hover] : null;

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: H }} role="img" aria-label={`${series.map((s) => s.name).join(', ')} by ${data.length} periods`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - 4} y1={y(t)} y2={y(t)} className="grid" />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="tick">{axisFormat(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = padL + band * i + band / 2;
          let acc = 0;
          const segs = d.values.map((v, si) => {
            if (stacked) {
              const top = acc + v; const gap = acc > 0 ? 2 : 0;
              const isTop = d.values.slice(si + 1).every((x) => x === 0);
              const yTop = y(top); const hgt = y(acc) - yTop - gap;
              acc = top;
              if (v <= 0 || hgt <= 0) return null;
              return isTop
                ? <path key={si} d={topRounded(cx - barW / 2, yTop, barW, hgt, 4)} fill={series[si].color} />
                : <rect key={si} x={cx - barW / 2} y={yTop} width={barW} height={hgt} fill={series[si].color} />;
            }
            const x = cx - groupW / 2 + si * (barW + 2);
            return v > 0 ? <path key={si} d={topRounded(x, y(v), barW, y(0) - y(v), 4)} fill={series[si].color} /> : null;
          });
          return (
            <g key={d.label + i}>
              {hover === i && <rect x={padL + band * i} y={padT} width={band} height={plotH} className="hover-band" />}
              {segs}
              {i % labelEvery === 0 && <text x={cx} y={H - 6} textAnchor="middle" className="tick">{d.label}</text>}
              <rect x={padL + band * i} y={padT} width={band} height={plotH + padB} fill="transparent" tabIndex={0}
                aria-label={`${d.title ?? d.label}: ${series.map((s, si) => `${s.name} ${format(d.values[si])}`).join(', ')}`}
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
            </g>
          );
        })}
      </svg>
      {h && hover !== null && (
        <div className={`tooltip ${hover > data.length / 2 ? 'left' : ''}`} style={{ left: padL + band * hover + band / 2 }} role="status">
          <strong>{h.title ?? h.label}</strong>
          {series.map((s, si) => <span key={s.name}><i style={{ background: s.color }} />{s.name}<b>{format(h.values[si])}</b></span>)}
          {stacked && series.length > 1 && <span className="total">Total<b>{format(h.values.reduce((a, b) => a + b, 0))}</b></span>}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars for ranked lists: one colour, value at the tip. */
export function BarList({ rows, format, color = SERIES[0] }: { rows: { label: string; value: number; sub?: string; href?: string }[]; format: (v: number) => string; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="barlist">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${format(r.value)}`}>
          <span className="bl-label">{r.label}{r.sub && <small>{r.sub}</small>}</span>
          <span className="bl-track">
            <span className="bl-bar" style={{ width: `${Math.max(r.value > 0 ? 1.5 : 0, (r.value / max) * 100)}%`, background: color }} />
            <span className="bl-value">{format(r.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Legend({ series }: { series: { name: string; color: string }[] }) {
  return <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>;
}

/** Card wrapper with a chart ⇄ table switch, so every value is readable without colour or hover. */
export function ChartCard({ title, aside, legend, table, children }: { title: string; aside?: string; legend?: ReactNode; table: { head: string[]; rows: (string | number)[][] }; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  const id = title.toLowerCase().replace(/\W+/g, '-');
  return (
    <section className="sheet-card chart-card" aria-labelledby={id}>
      <div className="split">
        <h3 id={id}>{title}</h3>
        <button className="icon-btn" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} aria-label={asTable ? `Show ${title} as a chart` : `Show ${title} as a table`} title={asTable ? 'Chart' : 'Table'}>
          {asTable ? <ChartColumn size={18} /> : <Table2 size={18} />}
        </button>
      </div>
      {aside && <span className="small muted">{aside}</span>}
      {asTable ? (
        <div className="table-scroll">
          <table className="table">
            <thead><tr>{table.head.map((h, i) => <th key={h} className={i ? 'num' : ''}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, ri) => <tr key={ri}>{r.map((c, i) => <td key={i} className={i ? 'num' : ''}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <>{legend}{children}</>}
    </section>
  );
}
