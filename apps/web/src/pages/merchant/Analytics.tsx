import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, FileText, FileDown, TriangleAlert, CircleCheck, Eye } from 'lucide-react';
import { api } from '../../lib/api';
import { rupees, rupeesWhole } from '../../lib/format';
import { Score, Skeleton } from '../../components/bits';
import { BarList, ChartCard, ColumnChart, Legend, SERIES } from '../../components/charts';

interface Analytics {
  range: { from: number; to: number; days: number; label: string };
  kpis: {
    sales: number; bills: number; avgBill: number; prevSales: number; salesChangePct: number | null;
    udhaarGiven: number; collected: number; interestCollected: number; collectionRatePct: number | null;
    outstanding: number; interestDue: number; totalDue: number; activeCustomers: number; newCustomers: number; customers: number;
    stockValue: number; lowStockCount: number; poolSavings: number;
  };
  daily: { day: string; cash: number; upi: number; udhaar: number; bills: number; collected: number }[];
  weekly: { weekOf: string; udhaarGiven: number; collected: number }[];
  weekday: { day: string; sales: number; bills: number }[];
  hourly: { hour: number; sales: number; bills: number }[];
  topProducts: { name: string; qty: number; amount: number }[];
  categories: { category: string; amount: number }[];
  ageing: { bucket: string; amount: number; entries: number }[];
  bands: { good: number; watch: number; risky: number };
  topDebtors: { id: string; name: string; phone: string | null; totalDue: number; score: number; band: 'good' | 'watch' | 'risky'; oldestLateDays: number }[];
}

const PRESETS = [
  { id: 'today', label: 'Today' }, { id: 'last_7_days', label: '7 days' }, { id: 'last_30_days', label: '30 days' },
  { id: 'this_month', label: 'This month' }, { id: 'last_month', label: 'Last month' }, { id: 'last_90_days', label: '90 days' },
] as const;

const MODES = [{ name: 'Cash', color: SERIES[0] }, { name: 'UPI', color: SERIES[1] }, { name: 'Udhaar', color: SERIES[2] }];
const FLOWS = [{ name: 'Udhaar given', color: SERIES[0] }, { name: 'Collected', color: SERIES[1] }];
const dayFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dShort = (ymd: string) => String(Number(ymd.slice(8)));
const dLong = (ymd: string) => dayFmt.format(new Date(`${ymd}T00:00:00Z`));
const todayIst = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);

export function AnalyticsPage() {
  const [period, setPeriod] = useState<string>('last_30_days');
  const [custom, setCustom] = useState({ from: '', to: todayIst() });
  const [applied, setApplied] = useState<{ from: string; to: string } | null>(null);
  const query = applied ? `from=${applied.from}&to=${applied.to}` : `period=${period}`;
  const { data: a, isLoading, error } = useQuery({ queryKey: ['analytics', query], queryFn: () => api.get<Analytics>(`/analytics?${query}`) });

  const exportHref = (format: string) => `/api/analytics/export?format=${format}&${query}`;

  return (
    <main className="page analytics">
      <div className="split">
        <h1 style={{ fontSize: 22 }}>Analytics</h1>
        <span className="small muted">{a ? `${a.range.label}, ${a.range.days} ${a.range.days === 1 ? 'day' : 'days'}` : ''}</span>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="chip-row" role="group" aria-label="Period">
          {PRESETS.map((p) => (
            <button key={p.id} className="chip" aria-pressed={!applied && period === p.id} onClick={() => { setApplied(null); setPeriod(p.id); }}>{p.label}</button>
          ))}
        </div>
        <form className="composer-row date-range" onSubmit={(e) => { e.preventDefault(); if (custom.from && custom.to) setApplied({ ...custom }); }}>
          <label className="small" htmlFor="df">From</label>
          <input id="df" type="date" className="input" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
          <label className="small" htmlFor="dt">to</label>
          <input id="dt" type="date" className="input" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          <button className="btn secondary small" disabled={!custom.from || !custom.to || custom.from > custom.to}>Apply</button>
        </form>
        <div className="export-row" aria-label="Download this report">
          <span className="small strong">Download</span>
          <a className="btn secondary small" href={exportHref('xlsx')} download><FileSpreadsheet />Excel</a>
          <a className="btn secondary small" href={exportHref('pdf')} download><FileText />PDF</a>
          <a className="btn ghost small" href={exportHref('csv')} download><FileDown />CSV</a>
        </div>
      </div>

      {error ? <div className="notice risky"><TriangleAlert size={20} /><span>{(error as Error).message}</span></div>
        : isLoading || !a ? <><Skeleton h={120} /><Skeleton h={220} n={2} /></> : <Dashboard a={a} />}
    </main>
  );
}

function Dashboard({ a }: { a: Analytics }) {
  const k = a.kpis;
  const many = a.daily.length > 45;
  const change = k.salesChangePct;
  const busiest = a.hourly.slice(7, 23);

  return (
    <>
      <section className="plate" aria-label="Sales">
        <div className="plate-row">
          <div>
            <div className="plate-label">Sales, {a.range.label.toLowerCase()}</div>
            <span className="plate-num">{rupeesWhole(k.sales)}</span>
          </div>
          {change !== null && <div className="plate-sub" style={{ textAlign: 'right' }}>{change >= 0 ? 'Up' : 'Down'} {Math.abs(change)}%<br />vs {rupeesWhole(k.prevSales)} before</div>}
        </div>
        <div className="plate-sub">{k.bills} bills, average {rupeesWhole(k.avgBill)}, {k.activeCustomers} named customers bought</div>
      </section>

      <dl className="kpi-grid">
        <div><dt>Udhaar given</dt><dd>{rupeesWhole(k.udhaarGiven)}</dd></div>
        <div><dt>Udhaar collected</dt><dd>{rupeesWhole(k.collected)}</dd>{k.collectionRatePct !== null && <span className="small muted">{k.collectionRatePct}% of what was given</span>}</div>
        <div><dt>Owed to you now</dt><dd>{rupeesWhole(k.totalDue)}</dd>{k.interestDue > 0 && <span className="small muted">incl. {rupees(k.interestDue)} interest</span>}</div>
        <div><dt>Stock value</dt><dd>{rupeesWhole(k.stockValue)}</dd><span className="small muted">{k.lowStockCount} items running low</span></div>
        <div><dt>New customers</dt><dd>{k.newCustomers}</dd><span className="small muted">of {k.customers} in all</span></div>
        <div><dt>Saved through pools</dt><dd>{rupeesWhole(k.poolSavings)}</dd></div>
      </dl>

      <ChartCard title="Daily sales by payment mode" legend={<Legend series={MODES} />}
        table={{ head: ['Date', 'Cash', 'UPI', 'Udhaar', 'Total', 'Bills'], rows: a.daily.map((d) => [dLong(d.day), rupees(d.cash), rupees(d.upi), rupees(d.udhaar), rupees(d.cash + d.upi + d.udhaar), d.bills]) }}>
        <ColumnChart series={MODES} format={rupees} labelEvery={many ? 7 : a.daily.length > 16 ? 3 : 1}
          data={a.daily.map((d) => ({ label: dShort(d.day), title: dLong(d.day), values: [d.cash, d.upi, d.udhaar] }))} />
      </ChartCard>

      <ChartCard title="Udhaar given and collected, by week" aside="Collected includes interest. Weeks start on the first day of the range."
        legend={<Legend series={FLOWS} />}
        table={{ head: ['Week of', 'Given', 'Collected'], rows: a.weekly.map((w) => [dLong(w.weekOf), rupees(w.udhaarGiven), rupees(w.collected)]) }}>
        <ColumnChart series={FLOWS} stacked={false} format={rupees} height={180}
          data={a.weekly.map((w) => ({ label: dShort(w.weekOf) + ' ' + dLong(w.weekOf).split(' ').at(-1), title: `Week of ${dLong(w.weekOf)}`, values: [w.udhaarGiven, w.collected] }))} />
      </ChartCard>

      <div className="two-col">
        <ChartCard title="Best sellers" table={{ head: ['Product', 'Qty', 'Sales'], rows: a.topProducts.map((p) => [p.name, p.qty, rupees(p.amount)]) }}>
          {a.topProducts.length ? <BarList format={rupeesWhole} rows={a.topProducts.map((p) => ({ label: p.name, value: p.amount, sub: `${p.qty} sold` }))} /> : <p className="small muted">No sales in this period.</p>}
        </ChartCard>
        <ChartCard title="Sales by category" table={{ head: ['Category', 'Sales'], rows: a.categories.map((c) => [c.category, rupees(c.amount)]) }}>
          {a.categories.length ? <BarList format={rupeesWhole} rows={a.categories.map((c) => ({ label: c.category, value: c.amount }))} /> : <p className="small muted">No sales in this period.</p>}
        </ChartCard>
      </div>

      <div className="two-col">
        <ChartCard title="Sales by weekday" table={{ head: ['Day', 'Sales', 'Bills'], rows: a.weekday.map((w) => [w.day, rupees(w.sales), w.bills]) }}>
          <ColumnChart series={[{ name: 'Sales', color: SERIES[0] }]} format={rupees} height={170} data={a.weekday.map((w) => ({ label: w.day, values: [w.sales] }))} />
        </ChartCard>
        <ChartCard title="Busiest hours" aside="7 am to 11 pm" table={{ head: ['Hour', 'Sales', 'Bills'], rows: a.hourly.filter((x) => x.bills).map((x) => [`${x.hour}:00`, rupees(x.sales), x.bills]) }}>
          <ColumnChart series={[{ name: 'Sales', color: SERIES[0] }]} format={rupees} height={170} labelEvery={3}
            data={busiest.map((x) => ({ label: `${x.hour % 12 || 12}${x.hour < 12 ? 'am' : 'pm'}`, title: `${x.hour}:00 to ${x.hour + 1}:00`, values: [x.sales] }))} />
        </ChartCard>
      </div>

      <div className="two-col">
        <ChartCard title="How late is the udhaar?" aside={`${rupeesWhole(k.outstanding)} unpaid udhaar, today`}
          table={{ head: ['How late', 'Entries', 'Amount'], rows: a.ageing.map((b) => [b.bucket, b.entries, rupees(b.amount)]) }}>
          <BarList format={rupeesWhole} rows={a.ageing.map((b) => ({ label: b.bucket, value: b.amount, sub: `${b.entries} entries` }))} />
        </ChartCard>
        <section className="sheet-card" aria-labelledby="bands">
          <h3 id="bands">Customers by credit score</h3>
          <div className="band-row">
            <span className="status good"><CircleCheck size={14} />{a.bands.good} good</span>
            <span className="status watch"><Eye size={14} />{a.bands.watch} to watch</span>
            <span className="status risky"><TriangleAlert size={14} />{a.bands.risky} risky</span>
          </div>
          <h3 style={{ marginTop: 8 }}>Who owes you the most</h3>
          <ul className="rows compact">
            {a.topDebtors.slice(0, 6).map((d) => (
              <li key={d.id}>
                <Link to={`/m/udhaar/${d.id}`} className="row">
                  <span className="main"><span className="title">{d.name}</span><span className="meta">{d.oldestLateDays ? `${d.oldestLateDays} days late` : 'Not late yet'}</span></span>
                  <span className="end"><span className="amount">{rupees(d.totalDue)}</span><Score score={d.score} band={d.band} /></span>
                </Link>
              </li>
            ))}
            {a.topDebtors.length === 0 && <li><div className="row muted">Nobody owes you anything.</div></li>}
          </ul>
        </section>
      </div>
    </>
  );
}
