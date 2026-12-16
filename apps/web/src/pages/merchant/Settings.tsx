import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, CircleCheck, ExternalLink, LogOut, CalendarClock, PackageSearch, FileBarChart, UserRound, Store } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useLogout, useMe } from '../../lib/auth';
import type { Notification } from '../../lib/types';
import { ago } from '../../lib/format';
import { Qr, SectionHead } from '../../components/bits';
import { useToast } from '../../components/Toast';

const JOBS = [
  { job: 'dues', label: 'Udhaar reminders to customers', when: 'Daily at 10 am', icon: CalendarClock },
  { job: 'lowstock', label: 'Low stock check', when: 'Whenever stock changes', icon: PackageSearch },
  { job: 'weekly', label: 'Weekly AI report', when: 'Mondays at 9 am', icon: FileBarChart },
  { job: 'monthly', label: 'Monthly AI report', when: '1st of the month at 9 am', icon: FileBarChart },
] as const;

const STATUS = { sent: { t: 'Sent on Telegram', c: 'good' }, logged: { t: 'Not on Telegram yet', c: 'quiet' }, failed: { t: 'Telegram failed', c: 'risky' } } as const;

export function SettingsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const logout = useLogout();
  const { data: me } = useMe();
  const { data: tg } = useQuery({ queryKey: ['telegram'], queryFn: () => api.get<{ linked: boolean; link: string; bot: string }>('/me/telegram'), refetchInterval: (q) => (q.state.data?.linked ? false : 4000) });
  const { data: feed } = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<Notification[]>('/notifications'), refetchInterval: 10_000 });
  const [upi, setUpi] = useState<string | null>(null);
  const [contact, setContact] = useState<string | null>(null);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => api.patch('/me/settings', { upiId: upi ?? undefined, scoreThreshold: threshold ?? undefined, contactPhone: contact?.trim() || undefined }),
    onSuccess: () => { toast('Settings saved'); setUpi(null); setThreshold(null); setContact(null); for (const k of ['me', 'customers', 'home']) qc.invalidateQueries({ queryKey: [k] }); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save', 'error'),
  });

  async function run(job: string, label: string) {
    setRunning(job);
    try {
      const r = await api.post<{ count: number }>(`/notifications/run/${job}`);
      toast(r.count ? `${label}: ${r.count} sent` : `${label}: nothing new to send today`);
      qc.invalidateQueries({ queryKey: ['notifications'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Failed', 'error');
    } finally { setRunning(null); }
  }

  const th = threshold ?? me?.scoreThreshold ?? 600;
  const dirty = upi !== null || threshold !== null || (contact !== null && contact.trim() !== '');

  return (
    <main className="page">
      <h1 style={{ fontSize: 22 }}>Settings and activity</h1>

      <section className="sheet-card" aria-labelledby="tgh">
        <h3 id="tgh">{tg?.linked ? 'Your Telegram alerts are on' : 'Get alerts on Telegram'}</h3>
        {tg?.linked ? (
          <span className="status good" style={{ alignSelf: 'flex-start' }}><CircleCheck size={14} />Connected to @{tg.bot}</span>
        ) : tg ? (
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <Qr value={tg.link} label="Telegram link for your shop" />
            <div className="stack" style={{ flex: 1, minWidth: 160 }}>
              <p className="small">Every udhaar and payment, customers' “I paid” messages to confirm, low stock, pool updates and your weekly report will come here.</p>
              <a className="btn primary small" href={tg.link} target="_blank" rel="noreferrer"><ExternalLink />Open Telegram</a>
            </div>
          </div>
        ) : null}
      </section>

      <section className="sheet-card" aria-labelledby="shop">
        <h3 id="shop">Shop</h3>
        <div className="field" id="contact">
          <label htmlFor="cph">Your mobile number</label>
          <input id="cph" className="input" inputMode="tel" placeholder={me?.phone ?? '10 digits'} value={contact ?? me?.contactPhone ?? ''} onChange={(e) => setContact(e.target.value)} />
          <span className="hint">{me?.contactPhone ? 'Nearby shops and suppliers see this number in pools and on the map.' : 'Not shared yet. Add it so nearby shops can call you to pool orders.'}</span>
        </div>
        <div className="field">
          <label htmlFor="upi">UPI ID for customer payments</label>
          <input id="upi" className="input" value={upi ?? me?.upiId ?? ''} onChange={(e) => setUpi(e.target.value)} />
          <span className="hint">Reminders carry a UPI QR for this ID, so check it is yours before sending.</span>
        </div>
        <div className="field">
          <label htmlFor="th">Warn me below credit score {th}</label>
          <input id="th" type="range" min={300} max={900} step={10} value={th} onChange={(e) => setThreshold(Number(e.target.value))} style={{ accentColor: 'var(--red)' }} />
          <span className="hint">Customers under {th} show a red warning when you give udhaar, and you get a Telegram alert.</span>
        </div>
        <button className="btn primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>Save settings</button>
      </section>

      <section className="section" aria-labelledby="jobs">
        <SectionHead title="Automatic messages" aside="Send any of them now" />
        <div className="panel">
          <ul className="rows">
            {JOBS.map(({ job, label, when, icon: Icon }) => (
              <li key={job}>
                <div className="row">
                  <span className="lead-icon quiet"><Icon size={20} /></span>
                  <span className="main"><span className="title">{label}</span><span className="meta">{when}</span></span>
                  <button className={`btn secondary small ${running === job ? 'loading' : ''}`} onClick={() => run(job, label)} disabled={!!running}><Send />Send now</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="feed">
        <SectionHead title="Recent messages" aside={feed ? `${feed.length} shown` : undefined} />
        <div className="panel">
          <ul className="rows">
            {(feed ?? []).slice(0, 30).map((n) => {
              const s = STATUS[n.status];
              return (
                <li key={n.id}>
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <span className={`lead-icon ${n.audience === 'customer' ? 'indigo' : 'quiet'}`}>{n.audience === 'customer' ? <UserRound size={20} /> : <Store size={20} />}</span>
                    <span className="main">
                      <span className="split"><span className="strong small">{n.audience === 'customer' ? `To ${n.customerName}` : 'To you'}</span><span className="small muted">{ago(n.createdAt)}</span></span>
                      <span className="small" style={{ whiteSpace: 'pre-wrap', color: 'var(--ink-2)' }}>{n.text.split('\nupi://')[0]}</span>
                      <span className={`status ${s.c}`} style={{ alignSelf: 'flex-start', marginTop: 4 }}>{s.t}</span>
                    </span>
                  </div>
                </li>
              );
            })}
            {feed?.length === 0 && <li><div className="row muted">No messages yet. Use Send now above to try one.</div></li>}
          </ul>
        </div>
      </section>

      <button className="btn secondary" onClick={logout}><LogOut />Log out</button>
    </main>
  );
}
