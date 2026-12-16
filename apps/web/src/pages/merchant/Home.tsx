import { Fragment } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TriangleAlert, PackageOpen, Handshake, IndianRupee, Phone, CircleCheck, X, MessageCircleQuestion, ChartColumn } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { useToast } from '../../components/Toast';
import type { Home } from '../../lib/types';
import { rupees, rupeesWhole, ago } from '../../lib/format';
import { Score, SectionHead, Skeleton } from '../../components/bits';
import { ReminderApprovalCard } from '../../components/ReminderApprovalCard';

export function HomePage() {
  const { data, isLoading } = useQuery({ queryKey: ['home'], queryFn: () => api.get<Home>('/home'), refetchInterval: 15_000 });
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const claim = useMutation({
    mutationFn: ({ id, ok }: { id: string; ok: boolean }) => api.post(`/claims/${id}/${ok ? 'confirm' : 'reject'}`),
    onSuccess: (_d, v) => { toast(v.ok ? 'Payment recorded, receipt sent' : 'Marked as not received; customer told'); for (const k of ['home', 'customers', 'customer', 'transactions']) qc.invalidateQueries({ queryKey: [k] }); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not update the payment', 'error'),
  });

  if (isLoading || !data) return <main className="page"><Skeleton h={150} /><Skeleton h={64} n={3} /></main>;

  const attention = data.riskyCustomers.length + data.lowStock.length;
  const weekChange = data.week.previousSales ? Math.round(((data.week.sales - data.week.previousSales) / data.week.previousSales) * 100) : 0;
  const max = Math.max(1, ...data.daily.map((d) => d.sales));
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <main className="page">
      <section className="plate" aria-label="Sales today">
        <div className="plate-label">Sales today</div>
        <span className="plate-num">{rupees(data.today.sales)}</span>
        <div className="plate-sub">
          {data.today.bills} bills, {rupees(data.today.udhaarGiven)} on udhaar, {rupees(data.today.collected)} udhaar collected
        </div>
      </section>

      <nav className="quick-links" aria-label="Insights">
        <Link to="/m/bill" className="quick"><MessageCircleQuestion size={22} /><span><strong>KhataSync Copilot</strong>Voice billing, customers, stock, pools &amp; reminders</span></Link>
        <Link to="/m/analytics" className="quick"><ChartColumn size={22} /><span><strong>Analytics</strong>Charts, plus Excel and PDF downloads</span></Link>
      </nav>

      {me && !me.contactPhone && (
        <Link to="/m/settings#contact" className="notice indigo link-quiet">
          <Phone size={20} />
          <span><strong>Add your mobile number</strong>Nearby shops see it in pools and on the map, so they can call you to order together.</span>
        </Link>
      )}

      {data.pendingReminders && data.pendingReminders.length > 0 && (
        <section className="section" aria-labelledby="rem-approve">
          <SectionHead title="Reminders to approve" aside="Review before sending" />
          <div className="stack" style={{ gap: 10 }}>
            {data.pendingReminders.map((r) => <ReminderApprovalCard key={r.id} reminder={r} />)}
          </div>
        </section>
      )}

      {data.pendingClaims.length > 0 && (
        <section className="section" aria-labelledby="claims">
          <SectionHead title="Payments to confirm" aside="Check your UPI app first" />
          <div className="panel">
            <ul className="rows">
              {data.pendingClaims.map((c) => (
                <li key={c.id}>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    <span className="lead-icon indigo"><IndianRupee size={20} /></span>
                    <span className="main">
                      <Link to={`/m/udhaar/${c.customerId}`} className="title link-quiet">{c.customerName} paid {rupees(c.amount)}?</Link>
                      <span className="meta">Said so on Telegram {ago(c.createdAt)}</span>
                    </span>
                    <span className="composer-row">
                      <button className="btn primary small" disabled={claim.isPending} onClick={() => claim.mutate({ id: c.id, ok: true })}><CircleCheck />Received</button>
                      <button className="icon-btn" aria-label="Not received" disabled={claim.isPending} onClick={() => claim.mutate({ id: c.id, ok: false })}><X size={18} /></button>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="section" aria-labelledby="attn">
        <SectionHead title="Needs your attention" aside={attention ? `${attention} items` : undefined} />
        {attention === 0 ? (
          <div className="notice good"><span>Stock is healthy and no customer is past the risk line.</span></div>
        ) : (
          <div className="panel">
            <ul className="rows">
              {data.riskyCustomers.map((c) => (
                <li key={c.id}>
                  <Link to={`/m/udhaar/${c.id}`} className="row">
                    <span className="lead-icon risky"><TriangleAlert size={20} /></span>
                    <span className="main">
                      <span className="title">{c.name} owes {rupees(c.totalDue)}</span>
                      <span className="meta risky">{c.credit.reasons[0]}</span>
                    </span>
                    <span className="end"><Score score={c.credit.score} band={c.credit.band} /></span>
                  </Link>
                </li>
              ))}
              {data.lowStock.map((p) => (
                <li key={p.id}>
                  <Link to={p.nudge ? `/m/pools#${p.nudge.poolId}` : '/m/stock'} className="row">
                    <span className={`lead-icon ${p.nudge ? 'indigo' : 'watch'}`}>{p.nudge ? <Handshake size={20} /> : <PackageOpen size={20} />}</span>
                    <span className="main">
                      <span className="title">{p.name} is running low</span>
                      <span className="meta">{p.stockQty} {p.unit} left, reorder at {p.reorderLevel}</span>
                      {p.nudge && <span className="meta" style={{ color: 'var(--indigo)', fontWeight: 700 }}>Join {p.nudge.shopName}'s pool and save {rupeesWhole(p.nudge.savings)}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="week">
        <SectionHead title="Last 14 days" aside={`This week ${rupees(data.week.sales)}, ${weekChange >= 0 ? 'up' : 'down'} ${Math.abs(weekChange)}%`} />
        <div className="panel" style={{ padding: '12px 14px' }}>
          <div className="bars" role="img" aria-label="Daily sales for the last 14 days">
            {data.daily.map((d) => (
              <div key={d.day} className={`bar ${d.day === todayKey ? 'today' : ''}`} style={{ height: `${(d.sales / max) * 100}%` }} title={`${d.day}: ${rupees(d.sales)}`} />
            ))}
          </div>
          <div className="bars-axis"><span>2 weeks ago</span><span>Today</span></div>
        </div>
        <div className="panel">
          <dl className="kv" style={{ padding: 14 }}>
            <dt>Udhaar outstanding</dt><dd>{rupees(data.totalOutstanding)}</dd>
            <dt>Saved through pools this week</dt><dd>{rupeesWhole(data.week.poolSavings)}</dd>
            {data.week.topItems.map((t, i) => (
              <Fragment key={t.name}><dt>{i === 0 ? 'Best sellers' : ''}</dt><dd>{t.name}</dd></Fragment>
            ))}
          </dl>
        </div>
      </section>
    </main>
  );
}
